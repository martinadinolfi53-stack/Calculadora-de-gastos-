// Combina registros que vienen de afuera (un archivo de respaldo) con los de este dispositivo.
// Regla única: gana el que se modificó último (campo «modificado»); si son iguales, no se toca nada.
// Nunca se borra nada de verdad: los borrados son lógicos (campo «borrado») y viajan como un cambio más.
// La misma regla sirve el día que haya sincronización entre dispositivos.

import type { BaseFinanzas } from '../db/base';
import type { Registro, Vencimiento } from '../db/tipos';

/** Tablas que entran en el respaldo. «config» no: el perfil activo y la última cuenta son de cada dispositivo. */
export const TABLAS = ['perfiles', 'cuentas', 'categorias', 'movimientos', 'programados', 'vencimientos', 'productos', 'stock', 'porPagar'] as const;
export type Tabla = (typeof TABLAS)[number];

/** Si en este dispositivo no hay perfil activo (por ejemplo, recién se restauró un respaldo), se elige el primero. */
export async function asegurarPerfilActivo(db: BaseFinanzas): Promise<void> {
  const activo = (await db.config.get('perfilActivo'))?.valor;
  const perfil = activo ? await db.perfiles.get(activo) : undefined;
  if (perfil && !perfil.borrado && !perfil.archivado) return;
  const primero = (await db.perfiles.toArray()).filter((p) => !p.borrado && !p.archivado).sort((a, b) => a.creado.localeCompare(b.creado))[0];
  if (primero) await db.config.put({ clave: 'perfilActivo', valor: primero.id });
}

/** Guarda en la base local los registros que vienen de un respaldo, si son más nuevos. Devuelve los que se guardaron. */
export async function aplicar(db: BaseFinanzas, tabla: Tabla, registros: Registro[]): Promise<Registro[]> {
  const guardados: Registro[] = [];
  const t = db.table(tabla);
  await db.transaction('rw', t, async () => {
    for (const r of registros) {
      if (!registroValido(r)) continue;
      const local = (await t.get(r.id)) as Registro | undefined;
      if (local && local.modificado >= r.modificado) continue;
      if (tabla === 'vencimientos' && !(await resolverVencimientoRepetido(db, r as Vencimiento))) continue;
      await t.put(r);
      guardados.push(r);
    }
  });
  return guardados;
}

function registroValido(r: unknown): r is Registro {
  const x = r as Registro;
  return Boolean(x) && typeof x.id === 'string' && x.id !== '' && typeof x.modificado === 'string' && typeof x.creado === 'string';
}

/**
 * Un fijo no puede tener dos vencimientos en la misma fecha (la base lo impide).
 * Si el respaldo trae uno generado en otro dispositivo, se queda uno solo,
 * siempre con la misma regla:
 * gana el que ya está pagado u omitido; si los dos están igual, gana el de id menor.
 * Devuelve true si el que llega es el que se queda.
 */
async function resolverVencimientoRepetido(db: BaseFinanzas, llega: Vencimiento): Promise<boolean> {
  const otro = await db.vencimientos.where('[programadoId+fecha]').equals([llega.programadoId, llega.fecha]).first();
  if (!otro || otro.id === llega.id) return true;
  const resuelto = (v: Vencimiento) => v.estado !== 'pendiente';
  const ganaElQueLlega = resuelto(llega) !== resuelto(otro) ? resuelto(llega) : llega.id < otro.id;
  if (ganaElQueLlega) await db.vencimientos.delete(otro.id);
  return ganaElQueLlega;
}

