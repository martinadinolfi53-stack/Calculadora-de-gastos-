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
  Registro,
  TipoCuenta,
  TipoPerfil,
} from './tipos';
import type { Currency } from '../lib/money';
import { isValidISODate, todayISO } from '../lib/dates';

/** Error con un mensaje pensado para mostrarle a la persona tal cual. */
export class ErrorDeDatos extends Error {}

const MAX_CENTS = 99_999_999_999;
const MONEDAS: Currency[] = ['UYU', 'USD'];
const TIPOS_CUENTA: TipoCuenta[] = ['banco', 'efectivo', 'billetera', 'ahorro', 'credito'];

function nuevoRegistro(): Registro {
  const ahora = new Date().toISOString();
  return { id: crypto.randomUUID(), creado: ahora, modificado: ahora, borrado: null };
}

function texto(valor: string | undefined, campo: string, obligatorio = false): string {
  const limpio = (valor ?? '').trim();
  if (obligatorio && limpio === '') throw new ErrorDeDatos(`Falta ${campo}.`);
  if (limpio.length > 200) throw new ErrorDeDatos(`${campo[0].toUpperCase()}${campo.slice(1)} es demasiado largo.`);
  return limpio;
}

function importePositivo(cents: number): number {
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents > MAX_CENTS) {
    throw new ErrorDeDatos('Revisá el importe: tiene que ser mayor que cero.');
  }
  return cents;
}

function fecha(valor: string): string {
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

export type DatosPerfil = { nombre: string; tipo: TipoPerfil; color: number; icono: string };

function validarPerfil(datos: DatosPerfil) {
  if (datos.tipo !== 'personal' && datos.tipo !== 'negocio') throw new ErrorDeDatos('Elegí el tipo de perfil.');
  if (!Number.isInteger(datos.color) || datos.color < 0 || datos.color > 360) throw new ErrorDeDatos('Elegí un color.');
  return { nombre: texto(datos.nombre, 'el nombre', true), tipo: datos.tipo, color: datos.color, icono: texto(datos.icono, 'el ícono', true) };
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
    await db.config.put({ clave: 'perfilActivo', valor: id });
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

async function perfilVigente(db: BaseFinanzas, perfilId: string): Promise<Perfil> {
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

/** Revisa que la cuenta y la categoría existan y sean del mismo perfil: nada se cruza entre perfiles. */
async function validarMovimiento(db: BaseFinanzas, perfilId: string, datos: DatosMovimiento) {
  if (datos.clase !== 'gasto' && datos.clase !== 'ingreso') throw new ErrorDeDatos('Tipo de movimiento desconocido.');
  const cuenta = await db.cuentas.get(datos.cuentaId);
  if (!cuenta || cuenta.borrado || cuenta.perfilId !== perfilId) throw new ErrorDeDatos('Elegí una cuenta de este perfil.');
  if (datos.categoriaId !== null) {
    const categoria = await db.categorias.get(datos.categoriaId);
    if (!categoria || categoria.borrado || categoria.perfilId !== perfilId || categoria.clase !== datos.clase) {
      throw new ErrorDeDatos('Elegí una categoría de este perfil.');
    }
  }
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

const claveUltimaCuenta = (perfilId: string) => `ultimaCuenta:${perfilId}`;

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
    const validos = await validarMovimiento(db, actual.perfilId, datos);
    await db.movimientos.update(id, { ...validos, modificado: new Date().toISOString() });
  });
}

/** Borrado lógico: el movimiento deja de contar pero se conserva, y se puede deshacer. */
export async function borrarMovimiento(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  const ahora = new Date().toISOString();
  await db.transaction('rw', db.movimientos, async () => {
    const actual = await db.movimientos.get(id);
    if (!actual || actual.borrado) return; // Ya estaba borrado: tocar dos veces no hace nada.
    await db.movimientos.update(id, { borrado: ahora, modificado: ahora });
  });
}

export async function deshacerBorrado(id: string, db: BaseFinanzas = dbPorDefecto): Promise<void> {
  await db.transaction('rw', db.movimientos, async () => {
    const actual = await db.movimientos.get(id);
    if (!actual || !actual.borrado) return;
    await db.movimientos.update(id, { borrado: null, modificado: new Date().toISOString() });
  });
}

export async function ultimaCuenta(perfilId: string, db: BaseFinanzas = dbPorDefecto): Promise<string | undefined> {
  return (await db.config.get(claveUltimaCuenta(perfilId)))?.valor;
}
