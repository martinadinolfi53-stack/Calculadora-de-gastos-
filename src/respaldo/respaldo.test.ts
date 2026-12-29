import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseFinanzas } from '../db/base';
import { borrarMovimiento, crearCuenta, crearPerfil, editarCuenta, registrarMovimiento } from '../db/servicios';
import type { Registro, Vencimiento } from '../db/tipos';
import { aplicar } from './combinar';
import { ArchivoInvalido, armarRespaldo, leerRespaldo, restaurarRespaldo } from './respaldo';
import { saldoCuenta } from '../lib/saldos';

let celular: BaseFinanzas;
let nuevo: BaseFinanzas;
let n = 0;

beforeEach(() => {
  celular = new BaseFinanzas(`resp-celu-${n}`);
  nuevo = new BaseFinanzas(`resp-nuevo-${n++}`);
});

afterEach(async () => {
  await celular.delete();
  await nuevo.delete();
});

const esperar = () => new Promise((ok) => setTimeout(ok, 5));

async function armarCelular() {
  const perfilId = await crearPerfil({ nombre: 'Personal', tipo: 'personal', color: 222, icono: 'user' }, celular);
  const cuentaId = await crearCuenta(perfilId, { nombre: 'Itaú', tipo: 'banco', moneda: 'UYU', saldoInicial: 100_000 }, celular);
  return { perfilId, cuentaId };
}

const gasto = (db: BaseFinanzas, perfilId: string, cuentaId: string, importe: number) =>
  registrarMovimiento(perfilId, { clase: 'gasto', cuentaId, importe, fecha: '2026-12-29', concepto: 'Ta-Ta', categoriaId: null }, db);

async function saldo(db: BaseFinanzas, cuentaId: string) {
  const cuenta = (await db.cuentas.get(cuentaId))!;
  const movs = await db.movimientos.where('cuentaId').equals(cuentaId).toArray();
  return saldoCuenta(cuenta, movs);
}

/** Como si el respaldo pasara por un archivo: texto y de vuelta. */
const porArchivo = async (db: BaseFinanzas) => leerRespaldo(JSON.stringify(await armarRespaldo(db)));

describe('respaldo y restauración', () => {
  it('un celular nuevo queda con los mismos datos, el mismo saldo y el perfil elegido', async () => {
    const { perfilId, cuentaId } = await armarCelular();
    await gasto(celular, perfilId, cuentaId, 25_050);
    const total = await restaurarRespaldo(nuevo, await porArchivo(celular));
    expect(total).toBeGreaterThan(0);
    expect(await nuevo.perfiles.count()).toBe(1);
    expect(await saldo(nuevo, cuentaId)).toBe(100_000 - 25_050);
    expect((await nuevo.config.get('perfilActivo'))?.valor).toBe(perfilId);
  });

  it('restaurar dos veces el mismo respaldo no duplica nada', async () => {
    const { perfilId, cuentaId } = await armarCelular();
    await gasto(celular, perfilId, cuentaId, 1_000);
    const respaldo = await porArchivo(celular);
    await restaurarRespaldo(nuevo, respaldo);
    expect(await restaurarRespaldo(nuevo, respaldo)).toBe(0);
    expect(await nuevo.movimientos.count()).toBe(1);
    expect(await saldo(nuevo, cuentaId)).toBe(99_000);
  });

  it('un respaldo viejo no pisa lo que se cambió después', async () => {
    const { cuentaId } = await armarCelular();
    const viejo = await porArchivo(celular);
    await esperar();
    await editarCuenta(cuentaId, { nombre: 'Itaú sueldo', tipo: 'banco', moneda: 'UYU', saldoInicial: 100_000 }, celular);
    expect(await restaurarRespaldo(celular, viejo)).toBe(0);
    expect((await celular.cuentas.get(cuentaId))?.nombre).toBe('Itaú sueldo');
  });

  it('un borrado viaja como borrado y el saldo cuadra', async () => {
    const { cuentaId, perfilId } = await armarCelular();
    const id = await gasto(celular, perfilId, cuentaId, 5_000);
    await restaurarRespaldo(nuevo, await porArchivo(celular));
    await esperar();
    await borrarMovimiento(id, celular);
    await restaurarRespaldo(nuevo, await porArchivo(celular));
    expect((await nuevo.movimientos.get(id))?.borrado).not.toBeNull();
    expect(await saldo(nuevo, cuentaId)).toBe(100_000);
  });

  it('restaurar no borra lo que solo está en este dispositivo', async () => {
    await armarCelular();
    const otroPerfil = await crearPerfil({ nombre: 'Negocio', tipo: 'negocio', color: 30, icono: 'store' }, nuevo);
    await restaurarRespaldo(nuevo, await porArchivo(celular));
    expect(await nuevo.perfiles.get(otroPerfil)).toBeDefined();
    expect(await nuevo.perfiles.count()).toBe(2);
  });
});

describe('archivos que no son respaldos', () => {
  it('rechaza texto que no es un respaldo', () => {
    expect(() => leerRespaldo('hola')).toThrow(ArchivoInvalido);
    expect(() => leerRespaldo('{"app":"otra","tablas":{}}')).toThrow(ArchivoInvalido);
    expect(() => leerRespaldo('{"app":"calculadora-de-gastos","version":1,"tablas":{"cuentas":"x"}}')).toThrow('dañado');
  });

  it('avisa si el respaldo es de una versión más nueva', () => {
    expect(() => leerRespaldo('{"app":"calculadora-de-gastos","version":2,"tablas":{}}')).toThrow('más nueva');
  });

  it('ignora registros rotos', async () => {
    const guardados = await aplicar(celular, 'cuentas', [{ nombre: 'sin id' } as unknown as Registro]);
    expect(guardados).toEqual([]);
    expect(await celular.cuentas.count()).toBe(0);
  });
});

describe('vencimientos repetidos', () => {
  it('dos vencimientos del mismo fijo y fecha quedan en uno: gana el ya pagado', async () => {
    const base = { creado: '2026-12-01T00:00:00.000Z', borrado: null, programadoId: 'p1', perfilId: 'x', fecha: '2026-12-10', importe: 100, nombre: 'UTE', movimientoId: null };
    const pendiente: Vencimiento = { ...base, id: 'a', modificado: '2026-12-01T00:00:00.000Z', estado: 'pendiente' };
    const pagado: Vencimiento = { ...base, id: 'b', modificado: '2026-12-02T00:00:00.000Z', estado: 'pagado' };
    await celular.vencimientos.add(pendiente);
    await aplicar(celular, 'vencimientos', [pagado]);
    expect((await celular.vencimientos.toArray()).map((v) => v.id)).toEqual(['b']);
    await nuevo.vencimientos.add(pagado);
    await aplicar(nuevo, 'vencimientos', [pendiente]);
    expect((await nuevo.vencimientos.toArray()).map((v) => v.id)).toEqual(['b']);
  });
});
