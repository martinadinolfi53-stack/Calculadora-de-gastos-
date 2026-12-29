// «Pendientes de pago»: gastos que ya se hicieron pero se pagan después.
// Ejemplo: el proveedor deja 30 panes el 3 y otros 30 el 17, y se le paga todo junto a fin de mes.
// Mientras está pendiente no toca ningún saldo: recién al pagarlo se crea el gasto en la cuenta.
// Los gastos fijos NO pasan por acá: tienen su propio vencimiento y se confirman desde Gastos fijos.

import { db as dbPorDefecto } from './base';
import type { BaseFinanzas } from './base';
import type { PorPagar } from './tipos';
import { ErrorDeDatos, borrarMovimiento, claveUltimaCuenta, fecha, importePositivo, nuevoRegistro, perfilVigente, validarMovimiento } from './servicios';
import type { DatosMovimiento } from './servicios';
import { borrarStock, deshacerBorrarStock } from './stock';

const TABLAS = (db: BaseFinanzas) => [db.perfiles, db.cuentas, db.categorias, db.movimientos, db.config, db.porPagar, db.stock];

/** Anota un gasto como pendiente de pago. La cuenta es con la que se piensa pagar. Devuelve su id. */
export async function anotarPorPagar(perfilId: string, datos: Omit<DatosMovimiento, 'clase'>, db: BaseFinanzas = dbPorDefecto): Promise<string> {
  const id = crypto.randomUUID();
  await db.transaction('rw', TABLAS(db), async () => {
    await perfilVigente(db, perfilId);
    const { clase: _clase, ...validos } = await validarMovimiento(db, perfilId, { ...datos, clase: 'gasto' });
    await db.porPagar.add({ ...nuevoRegistro(), id, perfilId, ...validos, stockId: null, estado: 'pendiente', movimientoId: null });
    await db.config.put({ clave: claveUltimaCuenta(perfilId), valor: validos.cuentaId });
  });
  return id;
}

export type DatosPago = {
  cuentaId: string;
  /** AAAA-MM-DD: el día que se paga. */
  fecha: string;
  /** Solo al pagar uno: si se terminó pagando otro importe. Sin él, se paga lo anotado. */
  importe?: number;
};

/**
 * Paga uno o varios pendientes con la misma cuenta y el mismo día. Cada uno se vuelve su propio gasto
 * (con su concepto, categoría y la fecha del pago), así el historial queda exacto.
 * Se paga todo o nada. Devuelve los ids de los gastos creados, en el mismo orden.
 */
export async function pagarPorPagar(ids: string[], datos: DatosPago, db: BaseFinanzas = dbPorDefecto): Promise<string[]> {
  if (ids.length === 0) throw new ErrorDeDatos('Elegí al menos un pendiente.');
  if (datos.importe !== undefined && ids.length > 1) throw new ErrorDeDatos('El importe se cambia pagando de a uno.');
  if (new Set(ids).size !== ids.length) throw new ErrorDeDatos('Hay un pendiente repetido.');
  const dia = fecha(datos.fecha);
  const creados: string[] = [];
  await db.transaction('rw', TABLAS(db), async () => {
    const cuenta = await db.cuentas.get(datos.cuentaId);
    for (const id of ids) {
      const deuda = await db.porPagar.get(id);
      if (!deuda || deuda.borrado) throw new ErrorDeDatos('Uno de los pendientes ya no existe.');
      if (deuda.estado !== 'pendiente') throw new ErrorDeDatos(`«${deuda.concepto}» ya estaba pago.`);
      await perfilVigente(db, deuda.perfilId);
      // Lo anotado está en la moneda de su cuenta: pagarlo con una cuenta en otra moneda daría un importe falso.
      const original = await db.cuentas.get(deuda.cuentaId);
      if (cuenta && original && cuenta.moneda !== original.moneda) {
        throw new ErrorDeDatos(`«${deuda.concepto}» está anotado en ${original.moneda}: pagalo con una cuenta en ${original.moneda}.`);
      }
      // Si la categoría se borró o se archivó mientras tanto, el pago la conserva igual (es la que se eligió al anotarlo).
      const categoria = deuda.categoriaId ? await db.categorias.get(deuda.categoriaId) : undefined;
      const validos = await validarMovimiento(
        db,
        deuda.perfilId,
        {
          clase: 'gasto',
          cuentaId: datos.cuentaId,
          importe: importePositivo(datos.importe ?? deuda.importe),
          fecha: dia,
          concepto: deuda.concepto,
          categoriaId: categoria && !categoria.borrado ? categoria.id : null,
          descripcion: deuda.descripcion,
          observaciones: deuda.observaciones,
        },
        { categoriaId: deuda.categoriaId },
      );
      const movimientoId = crypto.randomUUID();
      const ahora = new Date().toISOString();
      await db.movimientos.add({ ...nuevoRegistro(), id: movimientoId, perfilId: deuda.perfilId, ...validos, porPagarId: deuda.id, stockId: deuda.stockId });
      await db.porPagar.update(deuda.id, { estado: 'pagado', movimientoId, modificado: ahora });
      // La compra de stock queda unida a su gasto: borrarla desde Stock borra también el pago.
      if (deuda.stockId) await db.stock.update(deuda.stockId, { movimientoId, modificado: ahora });
      await db.config.put({ clave: claveUltimaCuenta(deuda.perfilId), valor: datos.cuentaId });
      creados.push(movimientoId);
    }
  });
  return creados;
}

/** «Deshacer» de un pago: borra los gastos creados y los pendientes vuelven a la lista. */
export async function deshacerPago(movimientoIds: string[], db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', [db.movimientos, db.vencimientos, db.porPagar, db.stock], async () => {
    for (const id of movimientoIds) await borrarMovimiento(id, db);
  });
}

/**
 * Borra un pendiente que se anotó por error (borrado lógico, con Deshacer).
 * Si vino con una compra de stock, se borra la compra entera: si no, quedaría mercadería que nadie pagó ni debe.
 */
export async function borrarPorPagar(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const deuda = await db.porPagar.get(id);
  if (!deuda || deuda.borrado) return;
  if (deuda.estado !== 'pendiente') throw new ErrorDeDatos('Ya está pago: para corregirlo, borrá su gasto en Movimientos.');
  if (deuda.stockId) return borrarStock(deuda.stockId, db);
  const ahora = new Date().toISOString();
  await db.porPagar.update(id, { borrado: ahora, modificado: ahora });
}

export async function deshacerBorrarPorPagar(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const deuda = await db.porPagar.get(id);
  if (!deuda || !deuda.borrado) return;
  if (deuda.stockId) return deshacerBorrarStock(deuda.stockId, db);
  const ahora = new Date().toISOString();
  await db.porPagar.update(id, { borrado: null, modificado: ahora });
}

/** Solo lo que falta pagar, vigente. */
export const sinPagar = (lista: PorPagar[]): PorPagar[] => lista.filter((d) => d.borrado === null && d.estado === 'pendiente');

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export type GrupoPorPagar = { concepto: string; moneda: string; items: PorPagar[]; total: number };

/**
 * Agrupa los pendientes por proveedor o concepto (sin importar mayúsculas ni tildes) y moneda,
 * para pagarle todo junto a cada uno. El más viejo primero dentro de cada grupo; los grupos, por el que más se debe.
 */
export function agruparPorPagar(lista: PorPagar[], monedaDe: (cuentaId: string) => string): GrupoPorPagar[] {
  const grupos = new Map<string, GrupoPorPagar>();
  for (const d of sinPagar(lista)) {
    const moneda = monedaDe(d.cuentaId);
    const clave = `${normalizar(d.concepto)}|${moneda}`;
    let g = grupos.get(clave);
    if (!g) {
      g = { concepto: d.concepto, moneda, items: [], total: 0 };
      grupos.set(clave, g);
    }
    g.items.push(d);
    g.total += d.importe;
  }
  for (const g of grupos.values()) g.items.sort((a, b) => (a.fecha !== b.fecha ? (a.fecha < b.fecha ? -1 : 1) : a.creado < b.creado ? -1 : 1));
  return [...grupos.values()].sort((a, b) => b.total - a.total || a.concepto.localeCompare(b.concepto, 'es'));
}
