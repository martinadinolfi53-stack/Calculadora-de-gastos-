import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { BaseFinanzas } from './base';
import {
  ErrorDeDatos,
  asegurarVencimientos,
  borrarMovimiento,
  borrarProgramado,
  confirmarVencimiento,
  crearCuenta,
  crearPerfil,
  crearProgramado,
  deshacerBorrado,
  editarProgramado,
  omitirVencimiento,
  reabrirVencimiento,
} from './servicios';
import type { DatosProgramado } from './servicios';
import { pendientesHasta, proyeccionPorMoneda, resumenPorMoneda, saldoCuenta } from '../lib/saldos';

let db: BaseFinanzas;
let n = 0;
let perfilId: string;
let cuentaId: string;

beforeEach(async () => {
  db = new BaseFinanzas(`fijos-${n++}`);
  perfilId = await crearPerfil({ nombre: 'Personal', tipo: 'personal', color: 222, icono: 'user' }, db);
  cuentaId = await crearCuenta(perfilId, { nombre: 'Itaú', tipo: 'banco', moneda: 'UYU', saldoInicial: 5_000_000 }, db);
});

afterEach(async () => {
  await db.delete();
});

const HOY = '2026-12-21';

const ute = (extra: Partial<DatosProgramado> = {}) =>
  crearProgramado(
    perfilId,
    { sentido: 'gasto', nombre: 'UTE', importe: 250_000, cuentaId, categoriaId: null, periodicidad: 'mensual', proximo: '2026-12-25', ...extra },
    db,
    HOY,
  );

const vencs = async (programadoId: string) => db.vencimientos.where('programadoId').equals(programadoId).sortBy('fecha');
const saldo = async () => saldoCuenta((await db.cuentas.get(cuentaId))!, await db.movimientos.toArray());

describe('gastos fijos', () => {
  it('al crearlo queda un solo vencimiento pendiente y el saldo no cambia', async () => {
    const id = await ute();
    const v = await vencs(id);
    expect(v.map((x) => [x.fecha, x.estado])).toEqual([['2026-12-25', 'pendiente']]);
    expect(await saldo()).toBe(5_000_000);
  });

  it('si la fecha ya pasó, guarda los vencidos sin resolver y el próximo', async () => {
    const id = await ute({ proximo: '2026-10-10' });
    expect((await vencs(id)).map((x) => x.fecha)).toEqual(['2026-10-10', '2026-11-10', '2026-12-10', '2027-01-10']);
    // Volver a revisar no duplica nada.
    await asegurarVencimientos(perfilId, HOY, db);
    expect(await vencs(id)).toHaveLength(4);
  });

  it('confirmar crea el gasto con el importe real, marca pagado y deja el próximo', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    const movId = await confirmarVencimiento(v.id, { importe: 268_050, cuentaId, fecha: HOY }, db, HOY);
    const mov = (await db.movimientos.get(movId))!;
    expect(mov).toMatchObject({ clase: 'gasto', importe: 268_050, concepto: 'UTE', programadoId: id, vencimientoId: v.id });
    expect(await saldo()).toBe(5_000_000 - 268_050);
    const despues = await vencs(id);
    expect(despues.map((x) => [x.fecha, x.estado])).toEqual([
      ['2026-12-25', 'pagado'],
      ['2027-01-25', 'pendiente'],
    ]);
  });

  it('dos toques en Confirmar no crean dos pagos', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    const datos = { importe: 250_000, cuentaId, fecha: HOY };
    const resultados = await Promise.allSettled([
      confirmarVencimiento(v.id, datos, db, HOY),
      confirmarVencimiento(v.id, datos, db, HOY),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ErrorDeDatos);
    expect(await db.movimientos.count()).toBe(1);
    expect(await vencs(id)).toHaveLength(2);
  });

  it('borrar el pago vuelve el vencimiento a pendiente, y Deshacer lo vuelve a pagado', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    const movId = await confirmarVencimiento(v.id, { importe: 250_000, cuentaId, fecha: HOY }, db, HOY);
    await borrarMovimiento(movId, db);
    expect((await db.vencimientos.get(v.id))).toMatchObject({ estado: 'pendiente', movimientoId: null });
    expect(await saldo()).toBe(5_000_000);
    await deshacerBorrado(movId, db);
    expect((await db.vencimientos.get(v.id))).toMatchObject({ estado: 'pagado', movimientoId: movId });
    expect(await saldo()).toBe(5_000_000 - 250_000);
  });

  it('no deja recuperar un pago borrado si el vencimiento ya se pagó con otro', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    const primero = await confirmarVencimiento(v.id, { importe: 250_000, cuentaId, fecha: HOY }, db, HOY);
    await borrarMovimiento(primero, db);
    await confirmarVencimiento(v.id, { importe: 260_000, cuentaId, fecha: HOY }, db, HOY);
    await expect(deshacerBorrado(primero, db)).rejects.toBeInstanceOf(ErrorDeDatos);
    expect(await saldo()).toBe(5_000_000 - 260_000);
  });

  it('omitir no mueve plata, deja el próximo y se puede deshacer', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    await omitirVencimiento(v.id, db, HOY);
    expect(await db.movimientos.count()).toBe(0);
    expect((await vencs(id)).map((x) => x.estado)).toEqual(['omitido', 'pendiente']);
    await reabrirVencimiento(v.id, db);
    expect((await db.vencimientos.get(v.id))?.estado).toBe('pendiente');
  });

  it('editar el importe cambia lo pendiente pero no los pagos viejos', async () => {
    const id = await ute();
    const [v] = await vencs(id);
    await confirmarVencimiento(v.id, { importe: 250_000, cuentaId, fecha: HOY }, db, HOY);
    await editarProgramado(
      id,
      { sentido: 'gasto', nombre: 'UTE casa', importe: 300_000, cuentaId, categoriaId: null, periodicidad: 'mensual', proximo: '2027-01-25' },
      db,
      HOY,
    );
    const [pagado, pendiente] = await vencs(id);
    expect(pagado).toMatchObject({ nombre: 'UTE', importe: 250_000 });
    expect(pendiente).toMatchObject({ nombre: 'UTE casa', importe: 300_000, fecha: '2027-01-25' });
  });

  it('editar la fecha mueve el próximo vencimiento y recalcula desde ahí', async () => {
    const id = await ute();
    await editarProgramado(
      id,
      { sentido: 'gasto', nombre: 'UTE', importe: 250_000, cuentaId, categoriaId: null, periodicidad: 'bimestral', proximo: '2026-12-31' },
      db,
      HOY,
    );
    const [v] = await vencs(id);
    expect(v.fecha).toBe('2026-12-31');
    await confirmarVencimiento(v.id, { importe: 250_000, cuentaId, fecha: HOY }, db, HOY);
    expect((await vencs(id)).map((x) => x.fecha)).toEqual(['2026-12-31', '2027-02-28']);
  });

  it('valida la cuenta del perfil y la periodicidad personalizada', async () => {
    const otro = await crearPerfil({ nombre: 'KND', tipo: 'negocio', color: 30, icono: 'store' }, db);
    const ajena = await crearCuenta(otro, { nombre: 'Caja', tipo: 'efectivo', moneda: 'UYU', saldoInicial: 0 }, db);
    await expect(ute({ cuentaId: ajena })).rejects.toBeInstanceOf(ErrorDeDatos);
    await expect(ute({ periodicidad: 'personalizado', cada: 0, unidad: 'dias' })).rejects.toBeInstanceOf(ErrorDeDatos);
    const id = await ute({ periodicidad: 'personalizado', cada: 10, unidad: 'dias', proximo: '2026-12-15' });
    expect((await vencs(id)).map((x) => x.fecha)).toEqual(['2026-12-15', '2026-12-25']);
  });

  it('un fijo borrado deja de contar en lo pendiente pero conserva su historial', async () => {
    const id = await ute();
    await borrarProgramado(id, db);
    const programados = await db.programados.toArray();
    expect(pendientesHasta(programados, await db.vencimientos.toArray(), '2026-12-31')).toEqual([]);
    expect(await vencs(id)).toHaveLength(1);
  });
});

describe('saldo proyectado', () => {
  it('resta gastos fijos pendientes y suma ingresos pendientes hasta fin de mes, sin tocar el saldo real', async () => {
    await ute(); // 2.500 el 25
    await ute({ nombre: 'Feria', importe: 100_000, periodicidad: 'semanal', proximo: '2026-12-22' }); // 22 y 29
    await crearProgramado(
      perfilId,
      { sentido: 'ingreso', nombre: 'Sueldo', importe: 4_000_000, cuentaId, categoriaId: null, periodicidad: 'mensual', proximo: '2026-12-30' },
      db,
      HOY,
    );
    const cuentas = await db.cuentas.toArray();
    const resumen = resumenPorMoneda(cuentas, await db.movimientos.toArray(), '2026-12');
    const pend = pendientesHasta(await db.programados.toArray(), await db.vencimientos.toArray(), '2026-12-31');
    expect(pend.map((p) => [p.programado.nombre, p.fecha, p.vencimientoId === null])).toEqual([
      ['Feria', '2026-12-22', false],
      ['UTE', '2026-12-25', false],
      ['Feria', '2026-12-29', true], // calculado al vuelo, no guardado
      ['Sueldo', '2026-12-30', false],
    ]);
    const proy = proyeccionPorMoneda(resumen, pend, () => 'UYU').get('UYU')!;
    expect(proy).toEqual({ gastosPendientes: 450_000, ingresosPendientes: 4_000_000, saldoProyectado: 5_000_000 - 450_000 + 4_000_000 });
    expect(resumen.get('UYU')!.saldoReal).toBe(5_000_000);
  });
});

describe('migración', () => {
  it('una base de la Fase 3 abre con la versión nueva y conserva sus datos', async () => {
    const nombre = `vieja-${n++}`;
    const vieja = new Dexie(nombre);
    vieja.version(1).stores({
      perfiles: 'id',
      cuentas: 'id, perfilId',
      categorias: 'id, perfilId',
      movimientos: 'id, perfilId, cuentaId, [perfilId+fecha]',
      config: 'clave',
    });
    await vieja.table('movimientos').add({ id: 'm1', perfilId: 'p1', cuentaId: 'c1', fecha: '2026-12-01', importe: 100, borrado: null });
    vieja.close();
    const nueva = new BaseFinanzas(nombre);
    expect(await nueva.movimientos.get('m1')).toMatchObject({ importe: 100 });
    expect(await nueva.programados.count()).toBe(0);
    await nueva.delete();
  });
});
