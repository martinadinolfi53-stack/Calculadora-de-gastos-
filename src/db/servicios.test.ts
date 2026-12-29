import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseFinanzas } from './base';
import {
  ErrorDeDatos,
  borrarMovimiento,
  crearCuenta,
  crearPerfil,
  deshacerBorrado,
  editarCuenta,
  editarMovimiento,
  editarPerfil,
  elegirPerfilActivo,
  registrarMovimiento,
  ultimaCuenta,
} from './servicios';
import { resumenPorMoneda, saldoCuenta } from '../lib/saldos';

let db: BaseFinanzas;
let n = 0;

beforeEach(() => {
  db = new BaseFinanzas(`prueba-${n++}`);
});

afterEach(async () => {
  await db.delete();
});

const perfil = (nombre = 'Personal', tipo: 'personal' | 'negocio' = 'personal') =>
  crearPerfil({ nombre, tipo, color: 222, icono: 'user' }, db);

const cuenta = (perfilId: string, nombre = 'Itaú', saldoInicial = 0) =>
  crearCuenta(perfilId, { nombre, tipo: 'banco', moneda: 'UYU', saldoInicial }, db);

const gasto = (perfilId: string, cuentaId: string, importe: number, extra: Partial<{ fecha: string; categoriaId: string | null }> = {}) =>
  registrarMovimiento(
    perfilId,
    { clase: 'gasto', cuentaId, importe, fecha: '2026-12-21', concepto: 'Ta-Ta', categoriaId: null, ...extra },
    db,
  );

const ingreso = (perfilId: string, cuentaId: string, importe: number) =>
  registrarMovimiento(
    perfilId,
    { clase: 'ingreso', cuentaId, importe, fecha: '2026-12-05', concepto: 'Sueldo', categoriaId: null },
    db,
  );

async function saldo(cuentaId: string) {
  const c = (await db.cuentas.get(cuentaId))!;
  return saldoCuenta(c, await db.movimientos.toArray());
}

describe('perfiles', () => {
  it('el primero queda activo y arranca con categorías según su tipo', async () => {
    const personal = await perfil();
    const negocio = await perfil('KND Burger', 'negocio');
    expect((await db.config.get('perfilActivo'))?.valor).toBe(personal);
    const cats = await db.categorias.where('perfilId').equals(negocio).toArray();
    expect(cats.map((c) => c.nombre)).toContain('Ventas');
    expect(cats.map((c) => c.nombre)).not.toContain('Sueldo');
    await elegirPerfilActivo(negocio, db);
    expect((await db.config.get('perfilActivo'))?.valor).toBe(negocio);
  });

  it('exige nombre', async () => {
    await expect(perfil('   ')).rejects.toBeInstanceOf(ErrorDeDatos);
    expect(await db.perfiles.count()).toBe(0);
  });
});

describe('saldos', () => {
  it('saldo = inicial + ingresos − gastos, exacto al centésimo', async () => {
    const p = await perfil();
    const c = await cuenta(p, 'Itaú', 1_000_000); // $ 10.000,00
    await gasto(p, c, 125_050); // $ 1.250,50
    await gasto(p, c, 10); // $ 0,10
    await ingreso(p, c, 20); // $ 0,20
    expect(await saldo(c)).toBe(1_000_000 - 125_050 - 10 + 20);
  });

  it('editar un gasto cambia el saldo por la diferencia, sin duplicar', async () => {
    const p = await perfil();
    const c = await cuenta(p, 'Itaú', 500_000);
    const id = await gasto(p, c, 100_000);
    await editarMovimiento(id, { clase: 'gasto', cuentaId: c, importe: 120_000, fecha: '2026-12-21', concepto: 'UTE', categoriaId: null }, db);
    expect(await saldo(c)).toBe(380_000);
    expect(await db.movimientos.count()).toBe(1);
  });

  it('borrar deja de contar, conserva el registro y Deshacer lo devuelve', async () => {
    const p = await perfil();
    const c = await cuenta(p, 'Itaú', 500_000);
    const id = await gasto(p, c, 100_000);
    await borrarMovimiento(id, db);
    await borrarMovimiento(id, db); // doble toque: no pasa nada raro
    expect(await saldo(c)).toBe(500_000);
    expect((await db.movimientos.get(id))?.borrado).not.toBeNull();
    await deshacerBorrado(id, db);
    expect(await saldo(c)).toBe(400_000);
  });

  it('mover un gasto a otra cuenta lo resta de la nueva y lo devuelve a la vieja', async () => {
    const p = await perfil();
    const itau = await cuenta(p, 'Itaú', 100_000);
    const brou = await cuenta(p, 'BROU', 100_000);
    const id = await gasto(p, itau, 30_000);
    await editarMovimiento(id, { clase: 'gasto', cuentaId: brou, importe: 30_000, fecha: '2026-12-21', concepto: 'Ta-Ta', categoriaId: null }, db);
    expect(await saldo(itau)).toBe(100_000);
    expect(await saldo(brou)).toBe(70_000);
  });

  it('una compra con tarjeta de crédito es gasto del mes y suma deuda, no baja el saldo real', async () => {
    const p = await perfil();
    const itau = await cuenta(p, 'Itaú', 1_000_000);
    const visa = await crearCuenta(p, { nombre: 'Visa', tipo: 'credito', moneda: 'UYU', saldoInicial: -50_000 }, db);
    await gasto(p, visa, 200_000);
    const r = resumenPorMoneda(await db.cuentas.toArray(), await db.movimientos.toArray(), '2026-12').get('UYU')!;
    expect(r.saldoReal).toBe(1_000_000);
    expect(r.deudaTarjetas).toBe(250_000);
    expect(r.gastosMes).toBe(200_000);
    expect(await saldo(itau)).toBe(1_000_000);
  });
});

describe('separación entre perfiles', () => {
  it('no se puede cargar un gasto en una cuenta de otro perfil', async () => {
    const personal = await perfil();
    const negocio = await perfil('KND Burger', 'negocio');
    const cajaNegocio = await cuenta(negocio, 'Caja');
    await expect(gasto(personal, cajaNegocio, 1000)).rejects.toThrow('cuenta de este perfil');
    expect(await db.movimientos.count()).toBe(0);
  });

  it('no se puede usar una categoría de otro perfil ni de la otra clase', async () => {
    const personal = await perfil();
    const negocio = await perfil('KND Burger', 'negocio');
    const c = await cuenta(personal);
    const ventas = (await db.categorias.where('perfilId').equals(negocio).toArray()).find((x) => x.nombre === 'Ventas')!;
    const sueldo = (await db.categorias.where('perfilId').equals(personal).toArray()).find((x) => x.nombre === 'Sueldo')!;
    await expect(gasto(personal, c, 1000, { categoriaId: ventas.id })).rejects.toThrow('categoría');
    await expect(gasto(personal, c, 1000, { categoriaId: sueldo.id })).rejects.toThrow('categoría');
  });

  it('editar no puede pasar un movimiento a una cuenta de otro perfil', async () => {
    const personal = await perfil();
    const negocio = await perfil('KND Burger', 'negocio');
    const mia = await cuenta(personal);
    const caja = await cuenta(negocio, 'Caja');
    const id = await gasto(personal, mia, 1000);
    await expect(
      editarMovimiento(id, { clase: 'gasto', cuentaId: caja, importe: 1000, fecha: '2026-12-21', concepto: 'x', categoriaId: null }, db),
    ).rejects.toBeInstanceOf(ErrorDeDatos);
    expect((await db.movimientos.get(id))?.cuentaId).toBe(mia);
  });

  it('los gastos de un perfil no aparecen en el resumen del otro', async () => {
    const personal = await perfil();
    const negocio = await perfil('KND Burger', 'negocio');
    const mia = await cuenta(personal, 'Itaú', 100_000);
    const caja = await cuenta(negocio, 'Caja', 900_000);
    await gasto(negocio, caja, 50_000);
    const cuentasPersonal = await db.cuentas.where('perfilId').equals(personal).toArray();
    const movsPersonal = await db.movimientos.where('perfilId').equals(personal).toArray();
    const r = resumenPorMoneda(cuentasPersonal, movsPersonal, '2026-12').get('UYU')!;
    expect(r).toEqual({ saldoReal: 100_000, deudaTarjetas: 0, ingresosMes: 0, gastosMes: 0 });
    expect(await saldo(mia)).toBe(100_000);
  });
});

describe('validaciones', () => {
  it.each([
    ['importe cero', { importe: 0 }],
    ['importe negativo', { importe: -500 }],
    ['importe con decimales sueltos', { importe: 10.5 }],
    ['fecha inexistente', { fecha: '2026-02-30' }],
    ['sin concepto', { concepto: '  ' }],
  ])('rechaza %s sin guardar nada', async (_caso, cambio) => {
    const p = await perfil();
    const c = await cuenta(p);
    await expect(
      registrarMovimiento(p, { clase: 'gasto', cuentaId: c, importe: 1000, fecha: '2026-12-21', concepto: 'Ta-Ta', categoriaId: null, ...cambio }, db),
    ).rejects.toBeInstanceOf(ErrorDeDatos);
    expect(await db.movimientos.count()).toBe(0);
  });

  it('la moneda de una cuenta no cambia si ya tiene movimientos', async () => {
    const p = await perfil();
    const c = await cuenta(p);
    await gasto(p, c, 1000);
    await expect(editarCuenta(c, { nombre: 'Itaú', tipo: 'banco', moneda: 'USD', saldoInicial: 0 }, db)).rejects.toThrow('moneda');
    await editarCuenta(c, { nombre: 'Itaú sueldo', tipo: 'banco', moneda: 'UYU', saldoInicial: 0 }, db);
    expect((await db.cuentas.get(c))?.nombre).toBe('Itaú sueldo');
  });

  it('recuerda la última cuenta usada en cada perfil', async () => {
    const p = await perfil();
    await cuenta(p, 'Itaú');
    const brou = await cuenta(p, 'BROU');
    await gasto(p, brou, 1000);
    expect(await ultimaCuenta(p, db)).toBe(brou);
  });
});

describe('persistencia', () => {
  it('los datos siguen ahí al cerrar y volver a abrir la base', async () => {
    const p = await perfil();
    const c = await cuenta(p, 'Itaú', 10_000);
    await gasto(p, c, 2_500);
    const nombre = db.name;
    db.close();
    const reabierta = new BaseFinanzas(nombre);
    const movs = await reabierta.movimientos.toArray();
    expect(movs).toHaveLength(1);
    expect(saldoCuenta((await reabierta.cuentas.get(c))!, movs)).toBe(7_500);
    reabierta.close();
    await db.open();
  });
});

describe('foto del perfil', () => {
  const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
  it('se guarda, se cambia y se quita', async () => {
    const id = await crearPerfil({ nombre: 'KND Burger', tipo: 'negocio', color: 18, icono: 'store', foto: FOTO }, db);
    expect((await db.perfiles.get(id))?.foto).toBe(FOTO);
    await editarPerfil(id, { nombre: 'KND Burger', tipo: 'negocio', color: 18, icono: 'store', foto: null }, db);
    expect((await db.perfiles.get(id))?.foto).toBeNull();
  });

  it('sin foto queda en null (los perfiles viejos siguen igual)', async () => {
    const id = await perfil();
    expect((await db.perfiles.get(id))?.foto).toBeNull();
  });

  it('rechaza algo que no es una foto achicada', async () => {
    await expect(crearPerfil({ nombre: 'X', tipo: 'personal', color: 222, icono: 'user', foto: 'javascript:alert(1)' }, db)).rejects.toThrow(ErrorDeDatos);
    const grande = 'data:image/jpeg;base64,' + 'A'.repeat(200_000);
    await expect(crearPerfil({ nombre: 'X', tipo: 'personal', color: 222, icono: 'user', foto: grande }, db)).rejects.toThrow('foto');
  });
});
