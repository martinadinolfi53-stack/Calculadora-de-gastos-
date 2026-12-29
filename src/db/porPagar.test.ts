import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseFinanzas } from './base';
import { ErrorDeDatos, borrarMovimiento, crearCuenta, crearPerfil, deshacerBorrado } from './servicios';
import { agruparPorPagar, anotarPorPagar, borrarPorPagar, deshacerBorrarPorPagar, deshacerPago, pagarPorPagar, sinPagar } from './porPagar';
import { borrarStock, comprasDelMes, crearProducto, deshacerBorrarStock, registrarStock, stockActual } from './stock';
import { proyeccionPorMoneda, resumenPorMoneda, saldoCuenta } from '../lib/saldos';
import { armarRespaldo, leerRespaldo, restaurarRespaldo } from '../respaldo/respaldo';

let db: BaseFinanzas;
let n = 0;
beforeEach(() => {
  db = new BaseFinanzas(`porpagar-${n++}`);
});
afterEach(async () => {
  await db.delete();
});

async function negocio() {
  const perfilId = await crearPerfil({ nombre: 'KND Burger', tipo: 'negocio', color: 30, icono: 'store' }, db);
  const brou = await crearCuenta(perfilId, { nombre: 'BROU', tipo: 'banco', moneda: 'UYU', saldoInicial: 1_000_000 }, db);
  const dolares = await crearCuenta(perfilId, { nombre: 'Dólares', tipo: 'banco', moneda: 'USD', saldoInicial: 50_000 }, db);
  const pan = await crearProducto(perfilId, { nombre: 'Pan', unidad: 'unidad', minimo: 30_000 }, db);
  return { perfilId, brou, dolares, pan };
}

const saldo = async (cuentaId: string) =>
  saldoCuenta((await db.cuentas.get(cuentaId))!, await db.movimientos.where('cuentaId').equals(cuentaId).toArray());
const compraPendiente = (pan: string, cuentaId: string, fecha: string, unidades: number, pesos: number, proveedor = 'Panadería') =>
  registrarStock(pan, { tipo: 'compra', cantidad: unidades * 1000, fecha, nota: proveedor, plata: { importe: pesos * 100, cuentaId, categoriaId: null, pendiente: true } }, db);

describe('Pendiente de pago', () => {
  it('una compra pendiente sube el stock y no toca la plata', async () => {
    const { brou, pan } = await negocio();
    await compraPendiente(pan, brou, '2026-12-03', 30, 600);
    expect(stockActual(await db.stock.toArray(), pan)).toBe(30_000);
    expect(await saldo(brou)).toBe(1_000_000);
    expect(await db.movimientos.count()).toBe(0);
    const [deuda] = await db.porPagar.toArray();
    expect(deuda).toMatchObject({ importe: 60_000, concepto: 'Panadería', descripcion: 'Pan (30 unidades)', estado: 'pendiente' });
  });

  it('pagar todo junto descuenta la suma una sola vez y cada compra queda con su gasto', async () => {
    const { brou, pan } = await negocio();
    await compraPendiente(pan, brou, '2026-12-03', 30, 600);
    await compraPendiente(pan, brou, '2026-12-17', 30, 650);
    const ids = sinPagar(await db.porPagar.toArray()).map((d) => d.id);
    const pagos = await pagarPorPagar(ids, { cuentaId: brou, fecha: '2026-12-31' }, db);
    expect(pagos).toHaveLength(2);
    expect(await saldo(brou)).toBe(1_000_000 - 125_000);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(0);
    // Pagar dos veces lo mismo no se puede.
    await expect(pagarPorPagar(ids, { cuentaId: brou, fecha: '2026-12-31' }, db)).rejects.toThrow(ErrorDeDatos);
    // La compra de stock queda unida al gasto.
    for (const s of await db.stock.toArray()) expect(pagos).toContain(s.movimientoId);
    // Deshacer el pago: la plata vuelve y los pendientes también.
    await deshacerPago(pagos, db);
    expect(await saldo(brou)).toBe(1_000_000);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(2);
    expect((await db.stock.toArray()).every((s) => s.movimientoId === null)).toBe(true);
  });

  it('borrar el gasto pagado lo devuelve a pendientes, y deshacer lo vuelve a pagar', async () => {
    const { perfilId, brou } = await negocio();
    const id = await anotarPorPagar(perfilId, { cuentaId: brou, importe: 20_000, fecha: '2026-12-10', concepto: 'Gomería', categoriaId: null }, db);
    const [mov] = await pagarPorPagar([id], { cuentaId: brou, fecha: '2026-12-29', importe: 18_000 }, db);
    expect(await saldo(brou)).toBe(1_000_000 - 18_000);
    expect((await db.movimientos.get(mov))!.fecha).toBe('2026-12-29');
    await borrarMovimiento(mov, db);
    expect((await db.porPagar.get(id))!.estado).toBe('pendiente');
    await deshacerBorrado(mov, db);
    expect((await db.porPagar.get(id))!.estado).toBe('pagado');
    expect(await saldo(brou)).toBe(1_000_000 - 18_000);
  });

  it('no se paga con una cuenta en otra moneda', async () => {
    const { perfilId, brou, dolares } = await negocio();
    const id = await anotarPorPagar(perfilId, { cuentaId: brou, importe: 20_000, fecha: '2026-12-10', concepto: 'Gomería', categoriaId: null }, db);
    await expect(pagarPorPagar([id], { cuentaId: dolares, fecha: '2026-12-29' }, db)).rejects.toThrow(/UYU/);
  });

  it('borrar un pendiente de stock borra la compra entera, y deshacer recupera las dos', async () => {
    const { brou, pan } = await negocio();
    const stockId = await compraPendiente(pan, brou, '2026-12-03', 30, 600);
    const [deuda] = await db.porPagar.toArray();
    await borrarPorPagar(deuda.id, db);
    expect(stockActual(await db.stock.toArray(), pan)).toBe(0);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(0);
    await deshacerBorrarPorPagar(deuda.id, db);
    expect(stockActual(await db.stock.toArray(), pan)).toBe(30_000);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(1);
    // Y al revés, desde Stock.
    await borrarStock(stockId, db);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(0);
    await deshacerBorrarStock(stockId, db);
    expect(sinPagar(await db.porPagar.toArray())).toHaveLength(1);
  });

  it('una venta no puede quedar pendiente de pago', async () => {
    const { brou, pan } = await negocio();
    await compraPendiente(pan, brou, '2026-12-03', 30, 600);
    await expect(
      registrarStock(pan, { tipo: 'venta', cantidad: 1000, fecha: '2026-12-04', plata: { importe: 100, cuentaId: brou, categoriaId: null, pendiente: true } }, db),
    ).rejects.toThrow(ErrorDeDatos);
  });

  it('el saldo real no cambia y el proyectado resta lo pendiente', async () => {
    const { perfilId, brou } = await negocio();
    await anotarPorPagar(perfilId, { cuentaId: brou, importe: 20_000, fecha: '2026-12-10', concepto: 'Gomería', categoriaId: null }, db);
    const cuentas = await db.cuentas.toArray();
    const resumen = resumenPorMoneda(cuentas, await db.movimientos.toArray(), '2026-12');
    expect(resumen.get('UYU')!.saldoReal).toBe(1_000_000);
    const proy = proyeccionPorMoneda(resumen, [], (id) => cuentas.find((c) => c.id === id)?.moneda, await db.porPagar.toArray());
    expect(proy.get('UYU')).toMatchObject({ gastosPendientes: 20_000, saldoProyectado: 980_000 });
  });

  it('agrupa por proveedor sin importar mayúsculas ni tildes', async () => {
    const { perfilId, brou } = await negocio();
    await anotarPorPagar(perfilId, { cuentaId: brou, importe: 100, fecha: '2026-12-10', concepto: 'Panadería', categoriaId: null }, db);
    await anotarPorPagar(perfilId, { cuentaId: brou, importe: 200, fecha: '2026-12-05', concepto: 'panaderia ', categoriaId: null }, db);
    await anotarPorPagar(perfilId, { cuentaId: brou, importe: 50, fecha: '2026-12-05', concepto: 'Carnicería', categoriaId: null }, db);
    const grupos = agruparPorPagar(await db.porPagar.toArray(), () => 'UYU');
    expect(grupos.map((g) => [g.total, g.items.length])).toEqual([[300, 2], [50, 1]]);
    expect(grupos[0].items[0].fecha).toBe('2026-12-05');
  });

  it('cuenta los pedidos del mes de un producto', async () => {
    const { brou, pan } = await negocio();
    await compraPendiente(pan, brou, '2026-11-28', 30, 600);
    await compraPendiente(pan, brou, '2026-12-03', 30, 600);
    await registrarStock(pan, { tipo: 'compra', cantidad: 20_000, fecha: '2026-12-17' }, db);
    await registrarStock(pan, { tipo: 'uso', cantidad: 10_000, fecha: '2026-12-18' }, db);
    expect(comprasDelMes(await db.stock.toArray(), pan, '2026-12')).toEqual({ veces: 2, cantidad: 50_000 });
  });

  it('el respaldo lleva los pendientes', async () => {
    const { perfilId, brou } = await negocio();
    await anotarPorPagar(perfilId, { cuentaId: brou, importe: 20_000, fecha: '2026-12-10', concepto: 'Gomería', categoriaId: null }, db);
    const texto = JSON.stringify(await armarRespaldo(db));
    const otro = new BaseFinanzas(`porpagar-otro-${n++}`);
    await restaurarRespaldo(otro, leerRespaldo(texto));
    expect(await otro.porPagar.count()).toBe(1);
    await otro.delete();
  });
});

import { cruzoElMinimo } from '../lib/avisos';
describe('Aviso de stock bajo', () => {
  it('avisa solo al llegar al mínimo, no en cada consumo siguiente', () => {
    expect(cruzoElMinimo(30_000, 35_000, 30_000)).toBe(true);
    expect(cruzoElMinimo(30_000, 35_000, 31_000)).toBe(false);
    expect(cruzoElMinimo(30_000, 30_000, 20_000)).toBe(false);
    expect(cruzoElMinimo(null, 35_000, 0)).toBe(false);
  });
});
