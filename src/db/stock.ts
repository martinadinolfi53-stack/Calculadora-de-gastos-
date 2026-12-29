// Stock de los perfiles de negocio: productos con su unidad y lo que entra y sale de cada uno.
// Igual que con la plata, el stock no se guarda como número: se suma desde los movimientos,
// así nunca queda desfasado de su historial.

import { db as dbPorDefecto } from './base';
import type { BaseFinanzas } from './base';
import type { MovimientoStock, Presentacion, Producto, TipoStock } from './tipos';
import {
  ErrorDeDatos,
  claveUltimaCuenta,
  fecha,
  importePositivo,
  nuevoRegistro,
  perfilVigente,
  texto,
  validarMovimiento,
} from './servicios';
import { ESCALA, UNIDADES, definicionDe, formatCantidad } from '../lib/cantidades';
import { todayISO } from '../lib/dates';

const MAX_CANTIDAD = 999_999_999_999;
const mismaClave = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0;

/** Stock actual: la suma de lo que entró menos lo que salió, sin contar lo borrado. */
export function stockActual(movimientos: MovimientoStock[], productoId?: string): number {
  return movimientos
    .filter((m) => m.borrado === null && (productoId === undefined || m.productoId === productoId))
    .reduce((total, m) => total + m.cantidad, 0);
}

export type ComprasDelMes = {
  /** Cuántas veces se compró (cuántos pedidos). */
  veces: number;
  /** Milésimas que entraron por compras, en la unidad del producto. */
  cantidad: number;
};

/** Las compras de un producto en un mes AAAA-MM, sin contar lo borrado. Para ver «cuántas veces pedí pan este mes». */
export function comprasDelMes(movimientos: MovimientoStock[], productoId: string, mes: string): ComprasDelMes {
  let veces = 0;
  let cantidad = 0;
  for (const m of movimientos) {
    if (m.borrado !== null || m.productoId !== productoId || m.tipo !== 'compra' || m.fecha.slice(0, 7) !== mes) continue;
    veces++;
    cantidad += m.cantidad;
  }
  return { veces, cantidad };
}

/** «Queda poco»: tiene un mínimo y el stock llegó a él o está por debajo. */
export function quedaPoco(producto: Producto, stock: number): boolean {
  return producto.minimo !== null && stock <= producto.minimo;
}

export type DatosProducto = { nombre: string; unidad: string; minimo: number | null; presentacion?: Presentacion | null };

function validarProducto(datos: DatosProducto) {
  const nombre = texto(datos.nombre, 'el nombre', true);
  const unidad = texto(datos.unidad, 'la unidad', true);
  if (unidad.length > 30) throw new ErrorDeDatos('La unidad es demasiado larga.');
  const minimo = datos.minimo;
  if (minimo !== null && (!Number.isSafeInteger(minimo) || minimo < 0 || minimo > MAX_CANTIDAD)) {
    throw new ErrorDeDatos('Revisá el mínimo.');
  }
  // Si escribió a mano una de la lista («Kg», «unidades»), se guarda la de la lista.
  const deLista = UNIDADES.find((u) => mismaClave(u.id, unidad) || mismaClave(u.singular, unidad) || mismaClave(u.plural, unidad));
  let presentacion: Presentacion | null = null;
  if (datos.presentacion) {
    const nombreP = texto(datos.presentacion.nombre, 'cómo se llama la presentación', true);
    if (nombreP.length > 30) throw new ErrorDeDatos('El nombre de la presentación es demasiado largo.');
    const equivale = datos.presentacion.equivale;
    if (!Number.isSafeInteger(equivale) || equivale <= 0 || equivale > MAX_CANTIDAD) throw new ErrorDeDatos('Revisá cuánto trae cada presentación.');
    presentacion = { nombre: nombreP, equivale };
  }
  return { nombre, unidad: deLista?.id ?? unidad, minimo, presentacion };
}

async function nombreLibre(db: BaseFinanzas, perfilId: string, nombre: string, salvoId?: string) {
  const repetido = (await db.productos.where('perfilId').equals(perfilId).toArray()).find(
    (p) => p.id !== salvoId && !p.borrado && mismaClave(p.nombre, nombre),
  );
  if (repetido) {
    throw new ErrorDeDatos(
      repetido.archivado ? `Ya tenés «${repetido.nombre}» archivado: desarchivalo en vez de crear otro.` : `Ya tenés un producto «${repetido.nombre}».`,
    );
  }
}

async function productoVigente(db: BaseFinanzas, id: string): Promise<Producto> {
  const producto = await db.productos.get(id);
  if (!producto || producto.borrado) throw new ErrorDeDatos('Ese producto ya no existe.');
  return producto;
}

/**
 * Solo los perfiles de negocio llevan stock.
 * `inicial` (milésimas, en la unidad del producto): lo que ya hay al crearlo, por ejemplo 5 kg de carne.
 * Se guarda como un ajuste «Stock inicial» de hoy: queda en el historial y no mueve plata.
 */
export async function crearProducto(
  perfilId: string,
  datos: DatosProducto,
  db: BaseFinanzas = dbPorDefecto,
  inicial = 0,
  hoy: string = todayISO(),
): Promise<string> {
  const validos = validarProducto(datos);
  if (!Number.isSafeInteger(inicial) || inicial < 0 || inicial > MAX_CANTIDAD) throw new ErrorDeDatos('Revisá cuánto tenés ahora.');
  const producto: Producto = { ...nuevoRegistro(), perfilId, ...validos, archivado: false };
  await db.transaction('rw', db.perfiles, db.productos, db.stock, async () => {
    const perfil = await perfilVigente(db, perfilId);
    if (perfil.tipo !== 'negocio') throw new ErrorDeDatos('El stock se lleva en los perfiles de negocio.');
    await nombreLibre(db, perfilId, validos.nombre);
    await db.productos.add(producto);
    if (inicial > 0) {
      await db.stock.add({
        ...nuevoRegistro(),
        perfilId,
        productoId: producto.id,
        tipo: 'ajuste',
        cantidad: inicial,
        fecha: hoy,
        nota: 'Stock inicial',
        movimientoId: null,
      });
    }
  });
  return producto.id;
}

/** La unidad no se puede cambiar si ya hay movimientos: «10 kg» pasaría a leerse «10 g». */
export async function editarProducto(id: string, datos: DatosProducto, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const validos = validarProducto(datos);
  await db.transaction('rw', db.productos, db.stock, async () => {
    const actual = await productoVigente(db, id);
    await nombreLibre(db, actual.perfilId, validos.nombre, id);
    if (validos.unidad !== actual.unidad) {
      const usados = await db.stock.where('productoId').equals(id).filter((m) => m.borrado === null).count();
      if (usados > 0) throw new ErrorDeDatos('La unidad no se puede cambiar porque el producto ya tiene movimientos.');
    }
    await db.productos.update(id, { ...validos, modificado: new Date().toISOString() });
  });
}

/** Archivado deja de aparecer en la lista y no acepta movimientos nuevos; su historial queda. */
export async function archivarProducto(id: string, archivado = true, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.productos, async () => {
    const actual = await productoVigente(db, id);
    if (actual.archivado === archivado) return;
    if (!archivado) await nombreLibre(db, actual.perfilId, actual.nombre, id);
    await db.productos.update(id, { archivado, modificado: new Date().toISOString() });
  });
}

/** La plata que se anota en el mismo paso: el gasto de una compra o el ingreso de una venta. */
export type PlataStock = {
  importe: number;
  cuentaId: string;
  categoriaId: string | null;
  /** Si se carga desde «Nuevo gasto»: el concepto y la descripción que escribió. Sin él, «Compra de Harina (10 kg)». */
  concepto?: string;
  descripcion?: string;
  /** Solo en compras: la mercadería entra ya, pero la plata se paga después (queda en «Pendientes de pago»). */
  pendiente?: boolean;
};

export type DatosStock = {
  tipo: TipoStock;
  /**
   * Milésimas, siempre positivas. En compra y venta, cuánto entra o sale.
   * En un ajuste, cuánto hay en realidad al contar: la app calcula la diferencia.
   */
  cantidad: number;
  fecha: string;
  nota?: string;
  /** Solo en compra y venta. Sin ella se mueve el stock y la plata no. */
  plata?: PlataStock | null;
  /** Si la cantidad está en la presentación del producto (maples) y no en su unidad (unidades). */
  enPresentacion?: boolean;
};

/**
 * Pasa una cantidad escrita en presentaciones a la unidad del producto: 2 maples de 30 → 60 unidades.
 * Si no da exacto (2,5 maples de 25 huevos = 62,5 huevos), avisa en vez de redondear.
 */
export function aUnidadDelProducto(producto: Producto, cantidad: number): number {
  const p = producto.presentacion;
  if (!p) throw new ErrorDeDatos('Este producto no tiene otra presentación.');
  const total = (cantidad * p.equivale) / ESCALA;
  if (!Number.isSafeInteger(total) || (definicionDe(producto.unidad).entera && total % ESCALA !== 0)) {
    throw new ErrorDeDatos(`No da justo en ${definicionDe(producto.unidad).plural}. Revisá la cantidad.`);
  }
  return total;
}

const SIN_STOCK = (disponible: number, unidad: string) =>
  `No alcanza: hay ${formatCantidad(disponible, unidad)}. Si en realidad tenés más, primero cargá un ajuste.`;

/**
 * Registra una compra, una venta o un ajuste. Si trae plata, en la misma transacción anota
 * el gasto o el ingreso en la cuenta elegida: se guarda todo o nada.
 * Devuelve el id del movimiento de stock.
 */
export async function registrarStock(productoId: string, datos: DatosStock, db: BaseFinanzas = dbPorDefecto): Promise<string> {
  if (!['compra', 'uso', 'venta', 'ajuste'].includes(datos.tipo)) throw new ErrorDeDatos('Tipo de movimiento desconocido.');
  const esAjuste = datos.tipo === 'ajuste';
  const escrita = datos.cantidad;
  if (esAjuste && datos.enPresentacion) throw new ErrorDeDatos('El ajuste se cuenta en la unidad del producto.');
  if (!Number.isSafeInteger(escrita) || escrita < (esAjuste ? 0 : 1) || escrita > MAX_CANTIDAD) {
    throw new ErrorDeDatos(esAjuste ? 'Escribí cuánto hay al contar.' : 'Revisá la cantidad: tiene que ser mayor que cero.');
  }
  if (esAjuste && datos.plata) throw new ErrorDeDatos('Un ajuste no mueve plata.');
  // El uso no mueve plata: lo que se gastó se anotó al comprar.
  if (datos.tipo === 'uso' && datos.plata) throw new ErrorDeDatos('El consumo no mueve plata: el gasto se anota en la compra.');
  const nota = texto(datos.nota, 'la nota');
  const dia = fecha(datos.fecha);
  const id = crypto.randomUUID();

  if (datos.plata?.pendiente && datos.tipo !== 'compra') throw new ErrorDeDatos('Solo una compra puede quedar pendiente de pago.');

  await db.transaction('rw', [db.perfiles, db.cuentas, db.categorias, db.movimientos, db.config, db.productos, db.stock, db.porPagar], async () => {
    const producto = await productoVigente(db, productoId);
    if (producto.archivado) throw new ErrorDeDatos(`«${producto.nombre}» está archivado. Desarchivalo para cargarle movimientos.`);
    await perfilVigente(db, producto.perfilId);
    const cantidad = datos.enPresentacion ? aUnidadDelProducto(producto, escrita) : escrita;
    if (cantidad > MAX_CANTIDAD) throw new ErrorDeDatos('Revisá la cantidad.');
    const comoSeEscribio = datos.enPresentacion
      ? formatCantidad(escrita, producto.presentacion!.nombre)
      : formatCantidad(cantidad, producto.unidad);
    const actual = stockActual(await db.stock.where('productoId').equals(productoId).toArray());

    let conSigno: number;
    if (datos.tipo === 'compra') conSigno = cantidad;
    else if (datos.tipo === 'venta' || datos.tipo === 'uso') {
      if (cantidad > actual) throw new ErrorDeDatos(SIN_STOCK(actual, producto.unidad));
      conSigno = -cantidad;
    } else {
      conSigno = cantidad - actual;
      if (conSigno === 0) throw new ErrorDeDatos(`Ya coincide: el stock es ${formatCantidad(actual, producto.unidad)}.`);
    }

    let movimientoId: string | null = null;
    let porPagarId: string | null = null;
    if (datos.plata) {
      const clase = datos.tipo === 'compra' ? 'gasto' : 'ingreso';
      const pendiente = Boolean(datos.plata.pendiente);
      // Pendiente: el concepto es el proveedor (la nota), así se juntan las compras para pagarle todo junto.
      const concepto =
        datos.plata.concepto?.trim() ||
        (pendiente
          ? nota || `Compra de ${producto.nombre}`
          : `${datos.tipo === 'compra' ? 'Compra' : 'Venta'} de ${producto.nombre} (${comoSeEscribio})`);
      const descripcion = datos.plata.descripcion?.trim() || (pendiente ? `${producto.nombre} (${comoSeEscribio})` : datos.plata.descripcion);
      const validos = await validarMovimiento(db, producto.perfilId, {
        clase,
        cuentaId: datos.plata.cuentaId,
        importe: importePositivo(datos.plata.importe),
        fecha: dia,
        concepto,
        categoriaId: datos.plata.categoriaId,
        descripcion,
        observaciones: nota,
      });
      if (pendiente) {
        // Pendiente de pago: queda anotado lo que se debe, sin tocar ningún saldo.
        porPagarId = crypto.randomUUID();
        const { clase: _clase, ...resto } = validos;
        await db.porPagar.add({
          ...nuevoRegistro(),
          id: porPagarId,
          perfilId: producto.perfilId,
          ...resto,
          stockId: id,
          estado: 'pendiente',
          movimientoId: null,
        });
      } else {
        movimientoId = crypto.randomUUID();
        await db.movimientos.add({ ...nuevoRegistro(), id: movimientoId, perfilId: producto.perfilId, ...validos, stockId: id });
      }
      await db.config.put({ clave: claveUltimaCuenta(producto.perfilId), valor: validos.cuentaId });
    }

    await db.stock.add({
      ...nuevoRegistro(),
      id,
      perfilId: producto.perfilId,
      productoId,
      tipo: datos.tipo,
      cantidad: conSigno,
      fecha: dia,
      nota,
      movimientoId,
      porPagarId,
    });
  });
  return id;
}

/**
 * Borrado lógico, con Deshacer. Si se anotó plata en el mismo paso, ese gasto o ingreso
 * (o lo que quedó pendiente de pago) también se borra: si no, quedaría una compra cobrada sin mercadería.
 * No se deja borrar una entrada si el stock quedaría negativo (ya se vendió).
 */
export async function borrarStock(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await cambiarBorrado(id, true, db);
}

export async function deshacerBorrarStock(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await cambiarBorrado(id, false, db);
}

async function cambiarBorrado(id: string, borrar: boolean, db: BaseFinanzas) {
  const ahora = new Date().toISOString();
  await db.transaction('rw', [db.productos, db.stock, db.movimientos, db.porPagar], async () => {
    const mov = await db.stock.get(id);
    if (!mov || (mov.borrado !== null) === borrar) return; // Ya estaba así: tocar dos veces no hace nada.
    const producto = await db.productos.get(mov.productoId);
    const actual = stockActual(await db.stock.where('productoId').equals(mov.productoId).toArray());
    const despues = borrar ? actual - mov.cantidad : actual + mov.cantidad;
    if (despues < 0) {
      throw new ErrorDeDatos(
        borrar
          ? `No se puede borrar: el stock quedaría en ${formatCantidad(despues, producto?.unidad ?? '')}. Primero borrá las ventas que salieron de acá.`
          : `No se puede deshacer: el stock quedaría en ${formatCantidad(despues, producto?.unidad ?? '')}.`,
      );
    }
    let plataBorradaJunto = false;
    if (mov.movimientoId) {
      const plata = await db.movimientos.get(mov.movimientoId);
      // Al deshacer solo se recupera si se había borrado junto con este movimiento.
      if (plata && (borrar ? plata.borrado === null : mov.plataBorradaJunto && plata.borrado !== null)) {
        await db.movimientos.update(plata.id, { borrado: borrar ? ahora : null, modificado: ahora });
        plataBorradaJunto = borrar;
      }
    }
    // Lo que se debía por esta compra se borra (y se recupera) junto con ella: no queda una deuda sin mercadería.
    if (mov.porPagarId) {
      const deuda = await db.porPagar.get(mov.porPagarId);
      if (deuda && (deuda.borrado === null) === borrar) {
        await db.porPagar.update(deuda.id, { borrado: borrar ? ahora : null, modificado: ahora });
      }
    }
    await db.stock.update(id, { borrado: borrar ? ahora : null, plataBorradaJunto, modificado: ahora });
  });
}
