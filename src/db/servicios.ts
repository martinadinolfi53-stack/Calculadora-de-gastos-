// Servicios: la única puerta para escribir en la base.
// Las pantallas nunca escriben directo: llaman acá, se valida todo y se escribe
// dentro de una transacción, así se guarda todo o nada.

import { db as dbPorDefecto } from './base';
import type { BaseFinanzas } from './base';
import type {
  Categoria,
  ClaseCategoria,
  ClaseMovimiento,
  Cuenta,
  Perfil,
  Programado,
  Registro,
  TipoCuenta,
  TipoPerfil,
  Vencimiento,
} from './tipos';
import type { Frecuencia, Periodicidad, Unidad } from '../lib/recurrencias';
import { frecuenciaDe, siguienteDespues } from '../lib/recurrencias';
import type { Currency } from '../lib/money';
import { isValidISODate, todayISO } from '../lib/dates';

/** Error con un mensaje pensado para mostrarle a la persona tal cual. */
export class ErrorDeDatos extends Error {}

const MAX_CENTS = 99_999_999_999;
const MONEDAS: Currency[] = ['UYU', 'USD'];
const TIPOS_CUENTA: TipoCuenta[] = ['banco', 'efectivo', 'billetera', 'ahorro', 'credito'];

export function nuevoRegistro(): Registro {
  const ahora = new Date().toISOString();
  return { id: crypto.randomUUID(), creado: ahora, modificado: ahora, borrado: null };
}

export function texto(valor: string | undefined, campo: string, obligatorio = false): string {
  const limpio = (valor ?? '').trim();
  if (obligatorio && limpio === '') throw new ErrorDeDatos(`Falta ${campo}.`);
  if (limpio.length > 200) throw new ErrorDeDatos(`${campo[0].toUpperCase()}${campo.slice(1)} es demasiado largo.`);
  return limpio;
}

export function importePositivo(cents: number): number {
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) {
    throw new ErrorDeDatos('Revisá el importe: tiene que ser mayor que cero.');
  }
  return cents;
}

export function fecha(valor: string): string {
  if (!isValidISODate(valor)) throw new ErrorDeDatos('Revisá la fecha.');
  return valor;
}

const CATEGORIAS_INICIALES: Record<TipoPerfil, Record<ClaseCategoria, string[]>> = {
  personal: {
    gasto: ['Supermercado', 'Comida afuera', 'Servicios', 'Vivienda', 'Transporte', 'Salud', 'Educación', 'Ocio', 'Ropa', 'Otros gastos'],
    ingreso: ['Sueldo', 'Otros ingresos'],
  },
  negocio: {
    gasto: ['Mercadería e insumos', 'Sueldos', 'Alquiler', 'Servicios', 'Impuestos', 'Mantenimiento', 'Publicidad', 'Otros gastos'],
    ingreso: ['Ventas', 'Otros ingresos'],
  },
};

export type DatosPerfil = { nombre: string; tipo: TipoPerfil; color: number; icono: string; foto?: string | null };

/** La foto se guarda achicada (ver lib/foto.ts): unos 15 KB. Más que esto es un error. */
const MAX_FOTO = 120_000;

function validarPerfil(datos: DatosPerfil) {
  if (datos.tipo !== 'personal' && datos.tipo !== 'negocio') throw new ErrorDeDatos('Elegí el tipo de perfil.');
  if (!Number.isInteger(datos.color) || datos.color < 0 || datos.color > 360) throw new ErrorDeDatos('Elegí un color.');
  const foto = datos.foto || null;
  if (foto !== null && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(foto) || foto.length > MAX_FOTO)) {
    throw new ErrorDeDatos('No se pudo usar esa foto. Probá con otra.');
  }
  return {
    nombre: texto(datos.nombre, 'el nombre', true),
    tipo: datos.tipo,
    color: datos.color,
    icono: texto(datos.icono, 'el ícono', true),
    foto,
  };
}

/** Crea el perfil con sus categorías iniciales. Si es el primero, queda como perfil activo. */
export async function crearPerfil(datos: DatosPerfil, db: BaseFinanzas = dbPorDefecto): Promise<string> {
  const perfil: Perfil = { ...nuevoRegistro(), ...validarPerfil(datos), moneda: 'UYU', archivado: false };
  await db.transaction('rw', db.perfiles, db.categorias, db.config, async () => {
    await db.perfiles.add(perfil);
    const categorias: Categoria[] = (['gasto', 'ingreso'] as const).flatMap((clase) =>
      CATEGORIAS_INICIALES[perfil.tipo][clase].map((nombre) => ({
        ...nuevoRegistro(),
        perfilId: perfil.id,
        nombre,
        clase,
        archivada: false,
      })),
    );
    await db.categorias.bulkAdd(categorias);
    const activo = await db.config.get('perfilActivo');
    if (!activo) await db.config.put({ clave: 'perfilActivo', valor: perfil.id });
  });
  return perfil.id;
}

export async function editarPerfil(id: string, datos: DatosPerfil, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const cambios = validarPerfil(datos);
  await db.transaction('rw', db.perfiles, async () => {
    const perfil = await db.perfiles.get(id);
    if (!perfil || perfil.borrado) throw new ErrorDeDatos('Ese perfil ya no existe.');
    // Cambiar de personal a negocio no toca las categorías que ya tiene.
    await db.perfiles.update(id, { ...cambios, modificado: new Date().toISOString() });
  });
}

export async function elegirPerfilActivo(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.perfiles, db.config, async () => {
    const perfil = await db.perfiles.get(id);
    if (!perfil || perfil.borrado) throw new ErrorDeDatos('Ese perfil ya no existe.');
    if (perfil.archivado) throw new ErrorDeDatos('Ese perfil está archivado. Desarchivalo para usarlo.');
    await db.config.put({ clave: 'perfilActivo', valor: id });
  });
}

/**
 * Archivar un perfil lo saca de la lista y del selector, pero no borra nada: cuentas,
 * movimientos y fijos quedan guardados. Si era el activo, pasa a estar activo otro.
 */
export async function archivarPerfil(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.perfiles, db.config, async () => {
    const perfil = await db.perfiles.get(id);
    if (!perfil || perfil.borrado) throw new ErrorDeDatos('Ese perfil ya no existe.');
    if (perfil.archivado) return;
    const otros = (await db.perfiles.toArray())
      .filter((p) => p.id !== id && !p.borrado && !p.archivado)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    if (otros.length === 0) throw new ErrorDeDatos('Es tu único perfil: no se puede archivar.');
    await db.perfiles.update(id, { archivado: true, modificado: new Date().toISOString() });
    const activo = (await db.config.get('perfilActivo'))?.valor;
    if (activo === id) await db.config.put({ clave: 'perfilActivo', valor: otros[0].id });
  });
}

export async function desarchivarPerfil(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.perfiles, async () => {
    const perfil = await db.perfiles.get(id);
    if (!perfil || perfil.borrado) throw new ErrorDeDatos('Ese perfil ya no existe.');
    if (!perfil.archivado) return;
    await db.perfiles.update(id, { archivado: false, modificado: new Date().toISOString() });
  });
}

export type DatosCuenta = { nombre: string; tipo: TipoCuenta; moneda: Currency; saldoInicial: number };

function validarCuenta(datos: DatosCuenta) {
  if (!TIPOS_CUENTA.includes(datos.tipo)) throw new ErrorDeDatos('Elegí el tipo de cuenta.');
  if (!MONEDAS.includes(datos.moneda)) throw new ErrorDeDatos('Elegí la moneda.');
  if (!Number.isSafeInteger(datos.saldoInicial) || Math.abs(datos.saldoInicial) > MAX_CENTS) {
    throw new ErrorDeDatos('Revisá el saldo.');
  }
  return { nombre: texto(datos.nombre, 'el nombre', true), tipo: datos.tipo, moneda: datos.moneda, saldoInicial: datos.saldoInicial };
}

export async function perfilVigente(db: BaseFinanzas, perfilId: string): Promise<Perfil> {
  const perfil = await db.perfiles.get(perfilId);
  if (!perfil || perfil.borrado) throw new ErrorDeDatos('Primero elegí un perfil.');
  return perfil;
}

export async function crearCuenta(perfilId: string, datos: DatosCuenta, db: BaseFinanzas = dbPorDefecto): Promise<string> {
  const cuenta: Cuenta = {
    ...nuevoRegistro(),
    ...validarCuenta(datos),
    perfilId,
    fechaSaldoInicial: todayISO(),
    archivada: false,
  };
  await db.transaction('rw', db.perfiles, db.cuentas, async () => {
    await perfilVigente(db, perfilId);
    await db.cuentas.add(cuenta);
  });
  return cuenta.id;
}

export async function editarCuenta(id: string, datos: DatosCuenta, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const cambios = validarCuenta(datos);
  await db.transaction('rw', db.cuentas, db.movimientos, async () => {
    const cuenta = await db.cuentas.get(id);
    if (!cuenta || cuenta.borrado) throw new ErrorDeDatos('Esa cuenta ya no existe.');
    if (cambios.moneda !== cuenta.moneda) {
      // Cambiar la moneda con movimientos cargados cambiaría el valor de todos ellos.
      const usados = await db.movimientos.where('cuentaId').equals(id).filter((m) => m.borrado === null).count();
      if (usados > 0) throw new ErrorDeDatos('La moneda no se puede cambiar porque la cuenta ya tiene movimientos.');
    }
    await db.cuentas.update(id, { ...cambios, modificado: new Date().toISOString() });
  });
}

/**
 * Archivar una cuenta la saca de las listas para cargar, pero sus movimientos se conservan
 * y su saldo sigue contando en el total: la plata no desaparece por archivar.
 */
export async function archivarCuenta(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.cuentas, db.programados, async () => {
    const cuenta = await db.cuentas.get(id);
    if (!cuenta || cuenta.borrado) throw new ErrorDeDatos('Esa cuenta ya no existe.');
    if (cuenta.archivada) return;
    // Un fijo vigente la propondría al confirmar: primero hay que pasarlo a otra cuenta.
    const fijos = (await db.programados.where('perfilId').equals(cuenta.perfilId).toArray()).filter(
      (p) => p.cuentaId === id && !p.borrado && !p.archivado,
    );
    if (fijos.length > 0) {
      const nombres = fijos.map((p) => `«${p.nombre}»`).join(', ');
      throw new ErrorDeDatos(`No se puede archivar: ${nombres} se paga${fijos.length > 1 ? 'n' : ''} con esta cuenta. Cambiale la cuenta primero.`);
    }
    await db.cuentas.update(id, { archivada: true, modificado: new Date().toISOString() });
  });
}

export async function desarchivarCuenta(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.cuentas, async () => {
    const cuenta = await db.cuentas.get(id);
    if (!cuenta || cuenta.borrado) throw new ErrorDeDatos('Esa cuenta ya no existe.');
    if (!cuenta.archivada) return;
    await db.cuentas.update(id, { archivada: false, modificado: new Date().toISOString() });
  });
}

/* ---------- Categorías ---------- */

const mismaClave = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0;

async function nombreLibre(db: BaseFinanzas, perfilId: string, clase: ClaseCategoria, nombre: string, salvoId?: string) {
  const repetida = (await db.categorias.where('perfilId').equals(perfilId).toArray()).find(
    (c) => c.id !== salvoId && !c.borrado && c.clase === clase && mismaClave(c.nombre, nombre),
  );
  if (repetida) {
    throw new ErrorDeDatos(
      repetida.archivada ? `Ya tenés «${repetida.nombre}» archivada: desarchivala en vez de crear otra.` : `Ya tenés una categoría «${repetida.nombre}».`,
    );
  }
}

export async function crearCategoria(
  perfilId: string,
  datos: { nombre: string; clase: ClaseCategoria },
  db: BaseFinanzas = dbPorDefecto,
): Promise<string> {
  if (datos.clase !== 'gasto' && datos.clase !== 'ingreso') throw new ErrorDeDatos('Elegí si es de gastos o de ingresos.');
  const nombre = texto(datos.nombre, 'el nombre', true);
  const categoria: Categoria = { ...nuevoRegistro(), perfilId, nombre, clase: datos.clase, archivada: false };
  await db.transaction('rw', db.perfiles, db.categorias, async () => {
    await perfilVigente(db, perfilId);
    await nombreLibre(db, perfilId, datos.clase, nombre);
    await db.categorias.add(categoria);
  });
  return categoria.id;
}

/** Renombrar cambia el nombre en todos los movimientos, también los viejos: guardan la categoría, no el texto. */
export async function renombrarCategoria(id: string, nombreNuevo: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const nombre = texto(nombreNuevo, 'el nombre', true);
  await db.transaction('rw', db.categorias, async () => {
    const cat = await db.categorias.get(id);
    if (!cat || cat.borrado) throw new ErrorDeDatos('Esa categoría ya no existe.');
    if (cat.nombre === nombre) return;
    await nombreLibre(db, cat.perfilId, cat.clase, nombre, id);
    await db.categorias.update(id, { nombre, modificado: new Date().toISOString() });
  });
}

/** Archivada deja de ofrecerse al cargar, pero los movimientos que la usan la siguen mostrando. */
export async function archivarCategoria(id: string, archivada = true, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.categorias, async () => {
    const cat = await db.categorias.get(id);
    if (!cat || cat.borrado) throw new ErrorDeDatos('Esa categoría ya no existe.');
    if (cat.archivada === archivada) return;
    if (!archivada) await nombreLibre(db, cat.perfilId, cat.clase, cat.nombre, id);
    await db.categorias.update(id, { archivada, modificado: new Date().toISOString() });
  });
}

export type DatosMovimiento = {
  clase: ClaseMovimiento;
  cuentaId: string;
  importe: number;
  fecha: string;
  concepto: string;
  categoriaId: string | null;
  descripcion?: string;
  observaciones?: string;
};

/** Lo que el registro ya tenía: una cuenta o categoría archivada se puede conservar, pero no elegir de nuevo. */
type Antes = { cuentaId?: string; categoriaId?: string | null };

/** Revisa que la cuenta y la categoría existan y sean del mismo perfil: nada se cruza entre perfiles. */
async function validarCuentaYCategoria(
  db: BaseFinanzas,
  perfilId: string,
  clase: ClaseMovimiento,
  cuentaId: string,
  categoriaId: string | null,
  antes: Antes = {},
) {
  const cuenta = await db.cuentas.get(cuentaId);
  if (!cuenta || cuenta.borrado || cuenta.perfilId !== perfilId) throw new ErrorDeDatos('Elegí una cuenta de este perfil.');
  if (cuenta.archivada && antes.cuentaId !== cuentaId) {
    throw new ErrorDeDatos(`La cuenta «${cuenta.nombre}» está archivada. Elegí otra o desarchivala.`);
  }
  if (categoriaId !== null) {
    const categoria = await db.categorias.get(categoriaId);
    if (!categoria || categoria.borrado || categoria.perfilId !== perfilId || categoria.clase !== clase) {
      throw new ErrorDeDatos('Elegí una categoría de este perfil.');
    }
    if (categoria.archivada && antes.categoriaId !== categoriaId) {
      throw new ErrorDeDatos(`La categoría «${categoria.nombre}» está archivada. Elegí otra o desarchivala.`);
    }
  }
}

export async function validarMovimiento(db: BaseFinanzas, perfilId: string, datos: DatosMovimiento, antes?: Antes) {
  if (datos.clase !== 'gasto' && datos.clase !== 'ingreso') throw new ErrorDeDatos('Tipo de movimiento desconocido.');
  await validarCuentaYCategoria(db, perfilId, datos.clase, datos.cuentaId, datos.categoriaId, antes);
  return {
    clase: datos.clase,
    cuentaId: datos.cuentaId,
    importe: importePositivo(datos.importe),
    fecha: fecha(datos.fecha),
    concepto: texto(datos.concepto, 'el concepto', true),
    categoriaId: datos.categoriaId,
    descripcion: texto(datos.descripcion, 'la descripción'),
    observaciones: texto(datos.observaciones, 'las observaciones'),
  };
}

export const claveUltimaCuenta = (perfilId: string) => `ultimaCuenta:${perfilId}`;

export async function registrarMovimiento(
  perfilId: string,
  datos: DatosMovimiento,
  db: BaseFinanzas = dbPorDefecto,
): Promise<string> {
  const id = crypto.randomUUID();
  await db.transaction('rw', [db.perfiles, db.cuentas, db.categorias, db.movimientos, db.config], async () => {
    await perfilVigente(db, perfilId);
    const validos = await validarMovimiento(db, perfilId, datos);
    await db.movimientos.add({ ...nuevoRegistro(), id, perfilId, ...validos });
    // La próxima vez la hoja arranca con la misma cuenta.
    await db.config.put({ clave: claveUltimaCuenta(perfilId), valor: validos.cuentaId });
  });
  return id;
}

export async function editarMovimiento(id: string, datos: DatosMovimiento, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', [db.cuentas, db.categorias, db.movimientos], async () => {
    const actual = await db.movimientos.get(id);
    if (!actual || actual.borrado) throw new ErrorDeDatos('Ese movimiento ya no existe.');
    const validos = await validarMovimiento(db, actual.perfilId, datos, actual);
    await db.movimientos.update(id, { ...validos, modificado: new Date().toISOString() });
  });
}

/**
 * Borrado lógico: el movimiento deja de contar pero se conserva, y se puede deshacer.
 * Si era el pago de un gasto fijo, ese vencimiento vuelve a quedar pendiente (y lo mismo con un «Pendiente de pago»).
 */
export async function borrarMovimiento(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const ahora = new Date().toISOString();
  await db.transaction('rw', [db.movimientos, db.vencimientos, db.porPagar, db.stock], async () => {
    const actual = await db.movimientos.get(id);
    if (!actual || actual.borrado) return; // Ya estaba borrado: tocar dos veces no hace nada.
    await db.movimientos.update(id, { borrado: ahora, modificado: ahora });
    if (actual.vencimientoId) {
      const venc = await db.vencimientos.get(actual.vencimientoId);
      if (venc && venc.movimientoId === id) {
        await db.vencimientos.update(venc.id, { estado: 'pendiente', movimientoId: null, modificado: ahora });
      }
    }
    // Si era el pago de un pendiente, la deuda vuelve a «Pendientes de pago».
    if (actual.porPagarId) {
      const deuda = await db.porPagar.get(actual.porPagarId);
      if (deuda && deuda.movimientoId === id) {
        await db.porPagar.update(deuda.id, { estado: 'pendiente', movimientoId: null, modificado: ahora });
        if (deuda.stockId) await db.stock.update(deuda.stockId, { movimientoId: null, modificado: ahora });
      }
    }
  });
}

export async function deshacerBorrado(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const ahora = new Date().toISOString();
  await db.transaction('rw', [db.movimientos, db.vencimientos, db.porPagar, db.stock], async () => {
    const actual = await db.movimientos.get(id);
    if (!actual || !actual.borrado) return;
    if (actual.porPagarId) {
      const deuda = await db.porPagar.get(actual.porPagarId);
      // Igual que con los fijos: si mientras tanto se pagó de otra forma, recuperarlo lo contaría dos veces.
      if (deuda && (deuda.estado !== 'pendiente' || deuda.borrado)) {
        throw new ErrorDeDatos('No se puede deshacer: ese pendiente ya figura pagado o se borró.');
      }
      if (deuda) {
        await db.porPagar.update(deuda.id, { estado: 'pagado', movimientoId: id, modificado: ahora });
        if (deuda.stockId) await db.stock.update(deuda.stockId, { movimientoId: id, modificado: ahora });
      }
    }
    if (actual.vencimientoId) {
      const venc = await db.vencimientos.get(actual.vencimientoId);
      // Si mientras tanto ese vencimiento se pagó con otro movimiento, recuperarlo lo contaría dos veces.
      if (venc && venc.estado !== 'pendiente') {
        throw new ErrorDeDatos('No se puede deshacer: ese vencimiento ya figura pagado con otro movimiento.');
      }
      if (venc) await db.vencimientos.update(venc.id, { estado: 'pagado', movimientoId: id, modificado: ahora });
    }
    await db.movimientos.update(id, { borrado: null, modificado: ahora });
  });
}

export async function ultimaCuenta(perfilId: string, db: BaseFinanzas = dbPorDefecto): Promise<string | undefined> {
  return (await db.config.get(claveUltimaCuenta(perfilId)))?.valor;
}

/* ---------- Gastos fijos e ingresos recurrentes ---------- */

export type DatosProgramado = {
  sentido: ClaseMovimiento;
  nombre: string;
  importe: number;
  cuentaId: string;
  categoriaId: string | null;
  periodicidad: Periodicidad;
  /** Solo para la periodicidad personalizada. */
  cada?: number;
  unidad?: Unidad;
  /** AAAA-MM-DD del próximo vencimiento. */
  proximo: string;
  observaciones?: string;
};

async function validarProgramado(db: BaseFinanzas, perfilId: string, datos: DatosProgramado, antes?: Antes) {
  if (datos.sentido !== 'gasto' && datos.sentido !== 'ingreso') throw new ErrorDeDatos('Tipo desconocido.');
  let personalizada: Frecuencia | undefined;
  if (datos.periodicidad === 'personalizado') {
    const cada = datos.cada ?? 0;
    if (!Number.isInteger(cada) || cada < 1 || cada > 366) throw new ErrorDeDatos('Revisá cada cuánto se repite.');
    if (datos.unidad !== 'dias' && datos.unidad !== 'semanas' && datos.unidad !== 'meses') {
      throw new ErrorDeDatos('Elegí días, semanas o meses.');
    }
    personalizada = { cada, unidad: datos.unidad };
  }
  const frecuencia = frecuenciaDe(datos.periodicidad, personalizada);
  if (!frecuencia) throw new ErrorDeDatos('Elegí la periodicidad.');
  await validarCuentaYCategoria(db, perfilId, datos.sentido, datos.cuentaId, datos.categoriaId, antes);
  return {
    sentido: datos.sentido,
    nombre: texto(datos.nombre, 'el nombre', true),
    importe: importePositivo(datos.importe),
    cuentaId: datos.cuentaId,
    categoriaId: datos.categoriaId,
    periodicidad: datos.periodicidad,
    frecuencia,
    observaciones: texto(datos.observaciones, 'las observaciones'),
    proximo: fecha(datos.proximo),
  };
}

const TOPE_GENERADOS = 120;

export const idVencimiento = (programadoId: string, fecha: string) => `v_${programadoId}_${fecha}`;

/**
 * Deja guardados los vencimientos que corresponden a un fijo: los ya vencidos sin resolver
 * y el próximo. Los de más adelante no se guardan (se calculan al proyectar).
 * Debe llamarse dentro de una transacción que incluya programados y vencimientos.
 */
async function completarVencimientos(db: BaseFinanzas, p: Programado, hoy: string): Promise<void> {
  if (p.borrado || p.archivado) return;
  const existentes = await db.vencimientos.where('programadoId').equals(p.id).sortBy('fecha');
  let ultimo: Pick<Vencimiento, 'fecha' | 'estado'> | undefined = existentes[existentes.length - 1];
  const ahora = new Date().toISOString();
  for (let i = 0; i < TOPE_GENERADOS; i++) {
    // Se agrega otro si el último ya pasó o ya está resuelto.
    if (ultimo && ultimo.fecha >= hoy && ultimo.estado === 'pendiente') break;
    const fecha = ultimo ? siguienteDespues(p.fechaAncla, p.frecuencia, ultimo.fecha) : p.fechaAncla;
    const venc: Vencimiento = {
      // Id fijo por fijo y fecha: si dos aparatos generan el mismo vencimiento, es el mismo registro
      // y la sincronización no lo duplica.
      id: idVencimiento(p.id, fecha),
      creado: ahora,
      modificado: ahora,
      borrado: null,
      programadoId: p.id,
      perfilId: p.perfilId,
      fecha,
      importe: p.importe,
      nombre: p.nombre,
      estado: 'pendiente',
      movimientoId: null,
    };
    await db.vencimientos.add(venc);
    ultimo = venc;
  }
}

/** Revisa todos los fijos del perfil y guarda los vencimientos que falten. No duplica nunca. */
export async function asegurarVencimientos(perfilId: string, hoy: string = todayISO(), db: BaseFinanzas = dbPorDefecto) {
  await db.transaction('rw', db.programados, db.vencimientos, async () => {
    const programados = await db.programados.where('perfilId').equals(perfilId).toArray();
    for (const p of programados) await completarVencimientos(db, p, hoy);
  });
}

export async function crearProgramado(
  perfilId: string,
  datos: DatosProgramado,
  db: BaseFinanzas = dbPorDefecto,
  hoy: string = todayISO(),
): Promise<string> {
  const id = crypto.randomUUID();
  await db.transaction('rw', [db.perfiles, db.cuentas, db.categorias, db.programados, db.vencimientos], async () => {
    await perfilVigente(db, perfilId);
    const { proximo, ...validos } = await validarProgramado(db, perfilId, datos);
    const programado: Programado = { ...nuevoRegistro(), id, perfilId, ...validos, fechaAncla: proximo, archivado: false };
    await db.programados.add(programado);
    await completarVencimientos(db, programado, hoy);
  });
  return id;
}

/** Próximo vencimiento pendiente de un fijo: el primero de hoy en adelante o, si no hay, el último pendiente. */
export function proximoPendiente(vencimientos: Vencimiento[], hoy: string): Vencimiento | undefined {
  const pendientes = vencimientos.filter((v) => v.estado === 'pendiente' && v.borrado === null).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  return pendientes.find((v) => v.fecha >= hoy) ?? pendientes[pendientes.length - 1];
}

/**
 * Cambiar nombre o importe actualiza lo pendiente pero no toca pagos viejos.
 * Cambiar la fecha o la periodicidad mueve el próximo vencimiento y recalcula desde ahí.
 */
export async function editarProgramado(
  id: string,
  datos: DatosProgramado,
  db: BaseFinanzas = dbPorDefecto,
  hoy: string = todayISO(),
): Promise<void> {
  await db.transaction('rw', [db.cuentas, db.categorias, db.programados, db.vencimientos], async () => {
    const actual = await db.programados.get(id);
    if (!actual || actual.borrado) throw new ErrorDeDatos('Ese gasto fijo ya no existe.');
    if (datos.sentido !== actual.sentido) throw new ErrorDeDatos('No se puede cambiar de gasto a ingreso.');
    const { proximo, ...validos } = await validarProgramado(db, actual.perfilId, datos, actual);
    const ahora = new Date().toISOString();
    const vencs = await db.vencimientos.where('programadoId').equals(id).toArray();
    for (const v of vencs) {
      if (v.estado === 'pendiente') await db.vencimientos.update(v.id, { nombre: validos.nombre, importe: validos.importe, modificado: ahora });
    }
    const prox = proximoPendiente(vencs, hoy);
    const cambioFrecuencia =
      validos.frecuencia.cada !== actual.frecuencia.cada || validos.frecuencia.unidad !== actual.frecuencia.unidad;
    let fechaAncla = actual.fechaAncla;
    if (prox && (prox.fecha !== proximo || cambioFrecuencia)) {
      if (vencs.some((v) => v.id !== prox.id && v.fecha === proximo)) {
        throw new ErrorDeDatos('Ya hay un vencimiento de este fijo en esa fecha.');
      }
      await db.vencimientos.update(prox.id, { fecha: proximo, modificado: ahora });
      fechaAncla = proximo; // Desde acá se calculan los siguientes.
    } else if (!prox) {
      fechaAncla = proximo;
    }
    await db.programados.update(id, { ...validos, fechaAncla, modificado: ahora });
    await completarVencimientos(db, (await db.programados.get(id))!, hoy);
  });
}

/** Borrado lógico: deja de avisar, pero el historial y los pagos quedan. Se puede deshacer. */
export async function borrarProgramado(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const ahora = new Date().toISOString();
  await db.transaction('rw', db.programados, async () => {
    const actual = await db.programados.get(id);
    if (!actual || actual.borrado) return;
    await db.programados.update(id, { borrado: ahora, modificado: ahora });
  });
}

export async function deshacerBorrarProgramado(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.programados, async () => {
    const actual = await db.programados.get(id);
    if (!actual || !actual.borrado) return;
    await db.programados.update(id, { borrado: null, modificado: new Date().toISOString() });
  });
}

export type DatosConfirmacion = { importe: number; cuentaId: string; fecha: string };

async function vencimientoPendiente(db: BaseFinanzas, id: string) {
  const venc = await db.vencimientos.get(id);
  if (!venc || venc.borrado) throw new ErrorDeDatos('Ese vencimiento ya no existe.');
  // Segundo toque o dos pestañas abiertas: se corta acá y no se crea otro pago.
  if (venc.estado !== 'pendiente') throw new ErrorDeDatos('Este vencimiento ya estaba confirmado.');
  const programado = await db.programados.get(venc.programadoId);
  if (!programado) throw new ErrorDeDatos('Ese gasto fijo ya no existe.');
  return { venc, programado };
}

/**
 * Confirmar el pago (o el cobro): en una sola transacción crea el movimiento, marca el vencimiento
 * como pagado y deja guardado el próximo. Devuelve el id del movimiento creado.
 */
export async function confirmarVencimiento(
  id: string,
  datos: DatosConfirmacion,
  db: BaseFinanzas = dbPorDefecto,
  hoy: string = todayISO(),
): Promise<string> {
  const movimientoId = crypto.randomUUID();
  await db.transaction(
    'rw',
    [db.perfiles, db.cuentas, db.categorias, db.movimientos, db.config, db.programados, db.vencimientos],
    async () => {
      const { venc, programado } = await vencimientoPendiente(db, id);
      await perfilVigente(db, venc.perfilId);
      // Si la categoría del fijo se borró, el pago queda sin categoría en vez de fallar.
      const categoria = programado.categoriaId ? await db.categorias.get(programado.categoriaId) : undefined;
      const validos = await validarMovimiento(db, venc.perfilId, {
        clase: programado.sentido,
        cuentaId: datos.cuentaId,
        importe: datos.importe,
        fecha: datos.fecha,
        concepto: venc.nombre,
        categoriaId: categoria && !categoria.borrado ? categoria.id : null,
      }, { categoriaId: programado.categoriaId });
      await db.movimientos.add({
        ...nuevoRegistro(),
        id: movimientoId,
        perfilId: venc.perfilId,
        ...validos,
        programadoId: programado.id,
        vencimientoId: venc.id,
      });
      await db.vencimientos.update(venc.id, { estado: 'pagado', movimientoId, modificado: new Date().toISOString() });
      await completarVencimientos(db, programado, hoy);
    },
  );
  return movimientoId;
}

/** «Omitir este mes»: el vencimiento se cierra sin mover plata y queda el próximo. */
export async function omitirVencimiento(id: string, db: BaseFinanzas = dbPorDefecto, hoy: string = todayISO()): Promise<void> {
  await db.transaction('rw', db.programados, db.vencimientos, async () => {
    const { venc, programado } = await vencimientoPendiente(db, id);
    await db.vencimientos.update(venc.id, { estado: 'omitido', modificado: new Date().toISOString() });
    await completarVencimientos(db, programado, hoy);
  });
}

/** Deshace «Omitir»: vuelve a quedar pendiente. */
export async function reabrirVencimiento(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.vencimientos, async () => {
    const venc = await db.vencimientos.get(id);
    if (!venc || venc.estado !== 'omitido') return;
    await db.vencimientos.update(id, { estado: 'pendiente', modificado: new Date().toISOString() });
  });
}
