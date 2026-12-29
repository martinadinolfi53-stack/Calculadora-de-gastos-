// Respaldo en un archivo: guarda todo lo del dispositivo y lo restaura en este u otro dispositivo
// (por ejemplo, para pasar los datos a la app en otra dirección).
// Restaurar nunca borra: suma lo que falta y actualiza lo que en el archivo es más nuevo.

import type { BaseFinanzas } from '../db/base';
import type { Registro } from '../db/tipos';
import { TABLAS, aplicar, asegurarPerfilActivo } from './combinar';
import type { Tabla } from './combinar';

const MARCA = 'calculadora-de-gastos';

export type Respaldo = { app: typeof MARCA; version: 1; creado: string; tablas: Record<Tabla, Registro[]> };

export async function armarRespaldo(db: BaseFinanzas): Promise<Respaldo> {
  const tablas = {} as Record<Tabla, Registro[]>;
  await db.transaction('r', TABLAS.map((t) => db.table(t)), async () => {
    for (const t of TABLAS) tablas[t] = (await db.table(t).toArray()) as Registro[];
  });
  return { app: MARCA, version: 1, creado: new Date().toISOString(), tablas };
}

export class ArchivoInvalido extends Error {}

export function leerRespaldo(texto: string): Respaldo {
  let datos: Respaldo;
  try {
    datos = JSON.parse(texto);
  } catch {
    throw new ArchivoInvalido('El archivo no es un respaldo de la Calculadora de gastos.');
  }
  if (datos?.app !== MARCA || typeof datos.tablas !== 'object' || datos.tablas === null)
    throw new ArchivoInvalido('El archivo no es un respaldo de la Calculadora de gastos.');
  if (datos.version !== 1) throw new ArchivoInvalido('Este respaldo es de una versión más nueva de la app. Actualizá la app y probá otra vez.');
  for (const t of TABLAS) {
    if (datos.tablas[t] !== undefined && !Array.isArray(datos.tablas[t])) throw new ArchivoInvalido('El archivo está dañado.');
  }
  return datos;
}

/** Devuelve cuántos registros se sumaron o actualizaron. */
export async function restaurarRespaldo(db: BaseFinanzas, respaldo: Respaldo): Promise<number> {
  let total = 0;
  await db.transaction('rw', TABLAS.map((t) => db.table(t)), async () => {
    for (const t of TABLAS) total += (await aplicar(db, t, respaldo.tablas[t] ?? [])).length;
  });
  await asegurarPerfilActivo(db);
  return total;
}

export const nombreDeArchivo = (hoy: string) => `calculadora-de-gastos-${hoy}.json`;
