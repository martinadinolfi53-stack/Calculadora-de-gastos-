import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseFinanzas } from './base';
import {
  archivarCategoria,
  archivarCuenta,
  archivarPerfil,
  confirmarVencimiento,
  crearCategoria,
  crearCuenta,
  crearPerfil,
  crearProgramado,
  desarchivarCuenta,
  desarchivarPerfil,
  editarMovimiento,
  editarProgramado,
  elegirPerfilActivo,
  registrarMovimiento,
  renombrarCategoria,
} from './servicios';
import type { DatosMovimiento } from './servicios';
import { resumenPorMoneda, saldoCuenta } from '../lib/saldos';

let db: BaseFinanzas;
let n = 0;
let personal: string;

beforeEach(async () => {
  db = new BaseFinanzas(`archivar-${n++}`);
  personal = await crearPerfil({ nombre: 'Personal', tipo: 'personal', color: 222, icono: 'user' }, db);
});

afterEach(async () => {
  await db.delete();
});

const cuenta = (nombre: string, saldoInicial = 0) =>
  crearCuenta(personal, { nombre, tipo: 'banco', moneda: 'UYU', saldoInicial }, db);

const datosGasto = (cuentaId: string, extra: Partial<DatosMovimiento> = {}): DatosMovimiento => ({
  clase: 'gasto',
  cuentaId,
  importe: 100_000,
  fecha: '2026-12-10',
  concepto: 'Ta-Ta',
  categoriaId: null,
  ...extra,
});

const categoria = async (nombre: string) =>
  (await db.categorias.where('perfilId').equals(personal).toArray()).find((c) => c.nombre === nombre)!;

describe('archivar cuentas', () => {
  it('conserva los movimientos y el saldo sigue contando en el total', async () => {
    const brou = await cuenta('BROU', 500_000);
    await cuenta('Itaú', 200_000);
    const id = await registrarMovimiento(personal, datosGasto(brou), db);
    await archivarCuenta(brou, db);

    expect((await db.cuentas.get(brou))?.archivada).toBe(true);
    expect((await db.movimientos.get(id))?.borrado).toBeNull();
    const c = (await db.cuentas.get(brou))!;
    expect(saldoCuenta(c, await db.movimientos.toArray())).toBe(400_000);
    const r = resumenPorMoneda(await db.cuentas.toArray(), await db.movimientos.toArray(), '2026-12').get('UYU')!;
    expect(r.saldoReal).toBe(600_000); // 400.000 del BROU archivado + 200.000 del Itaú
    expect(r.gastosMes).toBe(100_000); // el gasto viejo sigue en el mes
  });

  it('no deja cargar movimientos nuevos en una cuenta archivada', async () => {
    const brou = await cuenta('BROU');
    await archivarCuenta(brou, db);
    await expect(registrarMovimiento(personal, datosGasto(brou), db)).rejects.toThrow('archivada');
    expect(await db.movimientos.count()).toBe(0);
  });

  it('un movimiento viejo de una cuenta archivada se puede corregir sin cambiar la cuenta', async () => {
    const brou = await cuenta('BROU');
    const id = await registrarMovimiento(personal, datosGasto(brou), db);
    await archivarCuenta(brou, db);
    await editarMovimiento(id, datosGasto(brou, { importe: 120_000 }), db);
    expect((await db.movimientos.get(id))?.importe).toBe(120_000);
  });

  it('no se puede mover un movimiento hacia una cuenta archivada', async () => {
    const brou = await cuenta('BROU');
    const itau = await cuenta('Itaú');
    const id = await registrarMovimiento(personal, datosGasto(itau), db);
    await archivarCuenta(brou, db);
    await expect(editarMovimiento(id, datosGasto(brou), db)).rejects.toThrow('archivada');
    expect((await db.movimientos.get(id))?.cuentaId).toBe(itau);
  });

  it('no se archiva si un gasto fijo se paga con ella, y avisa cuál', async () => {
    const brou = await cuenta('BROU');
    await crearProgramado(
      personal,
      { sentido: 'gasto', nombre: 'UTE', importe: 250_000, cuentaId: brou, categoriaId: null, periodicidad: 'mensual', proximo: '2026-12-25' },
      db,
      '2026-12-21',
    );
    await expect(archivarCuenta(brou, db)).rejects.toThrow('«UTE»');
    expect((await db.cuentas.get(brou))?.archivada).toBe(false);
  });

  it('desarchivar la devuelve a la lista', async () => {
    const brou = await cuenta('BROU');
    await archivarCuenta(brou, db);
    await desarchivarCuenta(brou, db);
    await registrarMovimiento(personal, datosGasto(brou), db);
    expect(await db.movimientos.count()).toBe(1);
  });
});

describe('archivar perfiles', () => {
  it('no se puede archivar el único perfil', async () => {
    await expect(archivarPerfil(personal, db)).rejects.toThrow('único perfil');
    expect((await db.perfiles.get(personal))?.archivado).toBe(false);
  });

  it('si se archiva el activo, pasa a estar activo otro y no se pierde nada', async () => {
    const negocio = await crearPerfil({ nombre: 'KND Burger', tipo: 'negocio', color: 30, icono: 'store' }, db);
    const brou = await cuenta('BROU');
    await registrarMovimiento(personal, datosGasto(brou), db);
    await archivarPerfil(personal, db);

    expect((await db.config.get('perfilActivo'))?.valor).toBe(negocio);
    expect(await db.movimientos.where('perfilId').equals(personal).count()).toBe(1);
    expect(await db.cuentas.where('perfilId').equals(personal).count()).toBe(1);
    await expect(elegirPerfilActivo(personal, db)).rejects.toThrow('archivado');

    await desarchivarPerfil(personal, db);
    await elegirPerfilActivo(personal, db);
    expect((await db.config.get('perfilActivo'))?.valor).toBe(personal);
  });
});

describe('categorías', () => {
  it('renombrar cambia el nombre que muestran los movimientos viejos, sin tocarlos', async () => {
    const brou = await cuenta('BROU');
    const otros = await categoria('Otros gastos');
    const id = await registrarMovimiento(personal, datosGasto(brou, { categoriaId: otros.id }), db);
    const antes = await db.movimientos.get(id);
    await renombrarCategoria(otros.id, '  Varios  ', db);
    expect((await db.categorias.get(otros.id))?.nombre).toBe('Varios');
    expect(await db.movimientos.get(id)).toEqual(antes);
  });

  it('no deja dos categorías con el mismo nombre (sin importar mayúsculas ni tildes)', async () => {
    const sup = await categoria('Supermercado');
    await expect(renombrarCategoria(sup.id, 'educacion', db)).rejects.toThrow('Educación');
    await expect(crearCategoria(personal, { nombre: 'SUPERMERCADO', clase: 'gasto' }, db)).rejects.toThrow('Supermercado');
    // Con el mismo nombre pero de la otra clase sí se puede.
    await crearCategoria(personal, { nombre: 'Supermercado', clase: 'ingreso' }, db);
  });

  it('archivada: no se elige para algo nuevo, pero el movimiento viejo la conserva', async () => {
    const brou = await cuenta('BROU');
    const ocio = await categoria('Ocio');
    const id = await registrarMovimiento(personal, datosGasto(brou, { categoriaId: ocio.id }), db);
    await archivarCategoria(ocio.id, true, db);

    await expect(registrarMovimiento(personal, datosGasto(brou, { categoriaId: ocio.id }), db)).rejects.toThrow('archivada');
    await editarMovimiento(id, datosGasto(brou, { categoriaId: ocio.id, importe: 90_000 }), db);
    expect((await db.movimientos.get(id))?.categoriaId).toBe(ocio.id);

    await archivarCategoria(ocio.id, false, db);
    await registrarMovimiento(personal, datosGasto(brou, { categoriaId: ocio.id }), db);
  });

  it('un gasto fijo con categoría archivada se sigue pudiendo editar y confirmar', async () => {
    const brou = await cuenta('BROU', 1_000_000);
    const servicios = await categoria('Servicios');
    const datos = {
      sentido: 'gasto' as const,
      nombre: 'UTE',
      importe: 250_000,
      cuentaId: brou,
      categoriaId: servicios.id,
      periodicidad: 'mensual' as const,
      proximo: '2026-12-25',
    };
    const fijo = await crearProgramado(personal, datos, db, '2026-12-21');
    await archivarCategoria(servicios.id, true, db);
    await editarProgramado(fijo, { ...datos, importe: 260_000 }, db, '2026-12-21');
    const venc = (await db.vencimientos.where('programadoId').equals(fijo).first())!;
    const mov = await confirmarVencimiento(venc.id, { importe: 260_000, cuentaId: brou, fecha: '2026-12-25' }, db, '2026-12-21');
    expect((await db.movimientos.get(mov))?.categoriaId).toBe(servicios.id);
  });

  it('crear una categoría nueva la deja lista para usar', async () => {
    const brou = await cuenta('BROU');
    const mascotas = await crearCategoria(personal, { nombre: 'Mascotas', clase: 'gasto' }, db);
    await registrarMovimiento(personal, datosGasto(brou, { categoriaId: mascotas }), db);
    await expect(crearCategoria(personal, { nombre: '  ', clase: 'gasto' }, db)).rejects.toThrow('Falta');
  });
});
