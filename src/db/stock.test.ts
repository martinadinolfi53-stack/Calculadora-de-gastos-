import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaseFinanzas } from './base';
import { ErrorDeDatos, borrarMovimiento, crearCuenta, crearPerfil } from './servicios';
import {
  archivarProducto,
  borrarStock,
  crearProducto,
  deshacerBorrarStock,
  editarProducto,
  quedaPoco,
  registrarStock,
  stockActual,
} from './stock';
import { saldoCuenta } from '../lib/saldos';
import { formatCantidad, parseCantidad } from '../lib/cantidades';

let db: BaseFinanzas;
let n = 0;

beforeEach(() => {
  db = new BaseFinanzas(`stock-${n++}`);
});

afterEach(async () => {
  await db.delete();
});

const HOY = '2026-12-22';

async function negocio() {
  const perfilId = await crearPerfil({ nombre: 'KND Burger', tipo: 'negocio', color: 30, icono: 'store' }, db);
  const cuentaId = await crearCuenta(perfilId, { nombre: 'BROU', tipo: 'banco', moneda: 'UYU', saldoInicial: 1_000_000 }, db);
  const harina = await crearProducto(perfilId, { nombre: 'Harina', unidad: 'kg', minimo: 5000 }, db);
  return { perfilId, cuentaId, harina };
}

const stockDe = async (productoId: string) => stockActual(await db.stock.where('productoId').equals(productoId).toArray());
const saldo = async (cuentaId: string) =>
  saldoCuenta((await db.cuentas.get(cuentaId))!, await db.movimientos.where('cuentaId').equals(cuentaId).toArray());

describe('cantidades', () => {
  it('lee decimales con coma o punto y miles con punto', () => {
    expect(parseCantidad('1,5', 'kg')).toBe(1500);
    expect(parseCantidad('0.25', 'kg')).toBe(250);
    expect(parseCantidad('2.000', 'g')).toBe(2_000_000);
    expect(parseCantidad('0,125', 'l')).toBe(125);
    expect(parseCantidad('1,2345', 'kg')).toBeNull();
    expect(parseCantidad('abc', 'kg')).toBeNull();
  });

  it('no acepta decimales en lo que se cuenta de a uno', () => {
    expect(parseCantidad('3', 'unidad')).toBe(3000);
    expect(parseCantidad('2,5', 'unidad')).toBeNull();
    expect(parseCantidad('2,5', 'bolsa')).toBe(2500); // escrita a mano: acepta decimales
    expect(parseCantidad('2,5', 'maple')).toBeNull();
    expect(parseCantidad('1,5', 'docena')).toBe(1500);
  });

  it('muestra la cantidad con su unidad', () => {
    expect(formatCantidad(1500, 'kg')).toBe('1,5 kg');
    expect(formatCantidad(1000, 'unidad')).toBe('1 unidad');
    expect(formatCantidad(12000, 'unidad')).toBe('12 unidades');
    expect(formatCantidad(2000, 'bolsa')).toBe('2 bolsa');
    expect(formatCantidad(30000, 'feta')).toBe('30 fetas');
  });
});

describe('productos', () => {
  it('solo se crean en perfiles de negocio', async () => {
    const personal = await crearPerfil({ nombre: 'Personal', tipo: 'personal', color: 222, icono: 'user' }, db);
    await expect(crearProducto(personal, { nombre: 'Harina', unidad: 'kg', minimo: null }, db)).rejects.toThrow(ErrorDeDatos);
  });

  it('al crearlo se puede decir cuánto hay: queda como «Stock inicial» sin mover plata', async () => {
    const { perfilId, cuentaId } = await negocio();
    const carne = await crearProducto(perfilId, { nombre: 'Carne', unidad: 'kg', minimo: null }, db, 5500, HOY);
    expect(await stockDe(carne)).toBe(5500);
    const [mov] = await db.stock.where('productoId').equals(carne).toArray();
    expect(mov).toMatchObject({ tipo: 'ajuste', nota: 'Stock inicial', fecha: HOY, movimientoId: null });
    expect(await saldo(cuentaId)).toBe(1_000_000);
    const pan = await crearProducto(perfilId, { nombre: 'Pan', unidad: 'unidad', minimo: null }, db);
    expect(await db.stock.where('productoId').equals(pan).count()).toBe(0);
  });

  it('no repite nombres y reconoce unidades escritas a mano', async () => {
    const { perfilId } = await negocio();
    await expect(crearProducto(perfilId, { nombre: 'harina', unidad: 'kg', minimo: null }, db)).rejects.toThrow('Ya tenés');
    const pan = await crearProducto(perfilId, { nombre: 'Pan', unidad: 'Unidades', minimo: null }, db);
    expect((await db.productos.get(pan))!.unidad).toBe('unidad');
  });

  it('la unidad no cambia si ya hay movimientos', async () => {
    const { harina } = await negocio();
    await editarProducto(harina, { nombre: 'Harina 000', unidad: 'g', minimo: null }, db);
    await registrarStock(harina, { tipo: 'compra', cantidad: 10_000, fecha: HOY }, db);
    await expect(editarProducto(harina, { nombre: 'Harina 000', unidad: 'kg', minimo: null }, db)).rejects.toThrow('unidad');
  });

  it('archivado no acepta movimientos nuevos', async () => {
    const { harina } = await negocio();
    await archivarProducto(harina, true, db);
    await expect(registrarStock(harina, { tipo: 'compra', cantidad: 1000, fecha: HOY }, db)).rejects.toThrow('archivado');
  });
});

describe('movimientos de stock', () => {
  it('compra con plata: suma stock y anota el gasto en la cuenta, todo junto', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(harina, { tipo: 'compra', cantidad: 10_000, fecha: HOY, plata: { importe: 50_000, cuentaId, categoriaId: null } }, db);
    expect(await stockDe(harina)).toBe(10_000);
    expect(await saldo(cuentaId)).toBe(1_000_000 - 50_000);
    const [gasto] = await db.movimientos.toArray();
    expect(gasto.clase).toBe('gasto');
    expect(gasto.concepto).toBe('Compra de Harina (10 kg)');
  });

  it('compra sin plata: mueve el stock y no toca la cuenta', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(harina, { tipo: 'compra', cantidad: 2500, fecha: HOY }, db);
    expect(await stockDe(harina)).toBe(2500);
    expect(await saldo(cuentaId)).toBe(1_000_000);
  });

  it('venta: resta stock, anota el ingreso y no deja vender más de lo que hay', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(harina, { tipo: 'compra', cantidad: 3000, fecha: HOY }, db);
    await expect(registrarStock(harina, { tipo: 'venta', cantidad: 3500, fecha: HOY }, db)).rejects.toThrow('No alcanza');
    await registrarStock(harina, { tipo: 'venta', cantidad: 1250, fecha: HOY, plata: { importe: 20_000, cuentaId, categoriaId: null } }, db);
    expect(await stockDe(harina)).toBe(1750);
    expect(await saldo(cuentaId)).toBe(1_020_000);
  });

  it('si la plata no es válida, no se guarda nada', async () => {
    const { harina } = await negocio();
    await expect(
      registrarStock(harina, { tipo: 'compra', cantidad: 1000, fecha: HOY, plata: { importe: 100, cuentaId: 'no-existe', categoriaId: null } }, db),
    ).rejects.toThrow(ErrorDeDatos);
    expect(await db.stock.count()).toBe(0);
    expect(await db.movimientos.count()).toBe(0);
  });

  it('ajuste por conteo: guarda la diferencia y nunca mueve plata', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(harina, { tipo: 'compra', cantidad: 10_000, fecha: HOY }, db);
    const ajuste = await registrarStock(harina, { tipo: 'ajuste', cantidad: 9_200, fecha: HOY, nota: 'Se rompió una bolsa' }, db);
    expect((await db.stock.get(ajuste))!.cantidad).toBe(-800);
    expect(await stockDe(harina)).toBe(9_200);
    await expect(registrarStock(harina, { tipo: 'ajuste', cantidad: 9_200, fecha: HOY }, db)).rejects.toThrow('Ya coincide');
    await expect(
      registrarStock(harina, { tipo: 'ajuste', cantidad: 1000, fecha: HOY, plata: { importe: 1, cuentaId, categoriaId: null } }, db),
    ).rejects.toThrow('no mueve plata');
  });

  it('uso: resta stock sin mover plata', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(harina, { tipo: 'compra', cantidad: 5000, fecha: HOY }, db);
    await registrarStock(harina, { tipo: 'uso', cantidad: 1500, fecha: HOY, nota: 'Producción del día' }, db);
    expect(await stockDe(harina)).toBe(3500);
    await expect(registrarStock(harina, { tipo: 'uso', cantidad: 4000, fecha: HOY }, db)).rejects.toThrow('No alcanza');
    await expect(
      registrarStock(harina, { tipo: 'uso', cantidad: 100, fecha: HOY, plata: { importe: 1, cuentaId, categoriaId: null } }, db),
    ).rejects.toThrow('no mueve plata');
  });

  it('compra cargada desde «Nuevo gasto»: guarda el concepto que escribió', async () => {
    const { cuentaId, harina } = await negocio();
    await registrarStock(
      harina,
      { tipo: 'compra', cantidad: 25_000, fecha: HOY, plata: { importe: 90_000, cuentaId, categoriaId: null, concepto: 'Molino Florida', descripcion: 'Factura 123' } },
      db,
    );
    const [gasto] = await db.movimientos.toArray();
    expect(gasto.concepto).toBe('Molino Florida');
    expect(gasto.descripcion).toBe('Factura 123');
    expect(gasto.stockId).toBeTruthy();
    expect(await stockDe(harina)).toBe(25_000);
  });

  it('maples: se compra por maple y el stock cuenta huevos', async () => {
    const { perfilId, cuentaId } = await negocio();
    const huevos = await crearProducto(perfilId, { nombre: 'Huevos', unidad: 'unidad', minimo: null, presentacion: { nombre: 'maple', equivale: 30_000 } }, db);
    await registrarStock(huevos, { tipo: 'compra', cantidad: 2000, enPresentacion: true, fecha: HOY, plata: { importe: 50_000, cuentaId, categoriaId: null } }, db);
    expect(await stockDe(huevos)).toBe(60_000); // 2 maples = 60 huevos
    const [gasto] = await db.movimientos.toArray();
    expect(gasto.concepto).toBe('Compra de Huevos (2 maples)');
    await registrarStock(huevos, { tipo: 'uso', cantidad: 4000, fecha: HOY }, db); // 4 huevos
    expect(await stockDe(huevos)).toBe(56_000);
    // Medio maple de 30 da 15 huevos justos; un tercio no da justo.
    await registrarStock(huevos, { tipo: 'compra', cantidad: 500, enPresentacion: true, fecha: HOY }, db);
    expect(await stockDe(huevos)).toBe(71_000);
    await expect(registrarStock(huevos, { tipo: 'compra', cantidad: 333, enPresentacion: true, fecha: HOY }, db)).rejects.toThrow('No da justo');
  });

  it('avisa cuando queda poco', async () => {
    const { harina } = await negocio();
    const producto = (await db.productos.get(harina))!;
    expect(quedaPoco(producto, 5000)).toBe(true);
    expect(quedaPoco(producto, 5001)).toBe(false);
    expect(quedaPoco({ ...producto, minimo: null }, 0)).toBe(false);
  });

  it('borrar una compra borra también su gasto, y Deshacer recupera los dos', async () => {
    const { cuentaId, harina } = await negocio();
    const compra = await registrarStock(harina, { tipo: 'compra', cantidad: 10_000, fecha: HOY, plata: { importe: 50_000, cuentaId, categoriaId: null } }, db);
    await borrarStock(compra, db);
    expect(await stockDe(harina)).toBe(0);
    expect(await saldo(cuentaId)).toBe(1_000_000);
    await borrarStock(compra, db); // dos toques: no hace nada
    await deshacerBorrarStock(compra, db);
    expect(await stockDe(harina)).toBe(10_000);
    expect(await saldo(cuentaId)).toBe(950_000);
  });

  it('Deshacer no recupera un gasto que se había borrado aparte', async () => {
    const { cuentaId, harina } = await negocio();
    const compra = await registrarStock(harina, { tipo: 'compra', cantidad: 1000, fecha: HOY, plata: { importe: 5_000, cuentaId, categoriaId: null } }, db);
    const gastoId = (await db.stock.get(compra))!.movimientoId!;
    await borrarMovimiento(gastoId, db);
    await borrarStock(compra, db);
    await deshacerBorrarStock(compra, db);
    expect(await stockDe(harina)).toBe(1000);
    expect((await db.movimientos.get(gastoId))!.borrado).not.toBeNull();
  });

  it('no deja borrar una compra que ya se vendió', async () => {
    const { harina } = await negocio();
    const compra = await registrarStock(harina, { tipo: 'compra', cantidad: 2000, fecha: HOY }, db);
    await registrarStock(harina, { tipo: 'venta', cantidad: 1500, fecha: HOY }, db);
    await expect(borrarStock(compra, db)).rejects.toThrow('No se puede borrar');
    expect(await stockDe(harina)).toBe(500);
  });
});
