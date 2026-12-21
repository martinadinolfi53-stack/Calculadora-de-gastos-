// Lecturas para las pantallas. useLiveQuery vuelve a consultar sola cuando cambia la base,
// así cualquier pantalla abierta se actualiza apenas se guarda algo.

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './base';
import type { Categoria, Cuenta, Movimiento, Perfil } from './tipos';

const vigente = (r: { borrado: string | null }) => r.borrado === null;
const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es');

/** Alfabético, pero «Otros gastos» y «Otros ingresos» siempre al final. */
const categoriasEnOrden = (a: { nombre: string }, b: { nombre: string }) => {
  const otros = (n: string) => (n.startsWith('Otros ') ? 1 : 0);
  return otros(a.nombre) - otros(b.nombre) || porNombre(a, b);
};

/** undefined mientras carga; después, la lista (vacía si no hay). */
export function usePerfiles(): Perfil[] | undefined {
  return useLiveQuery(async () => (await db.perfiles.toArray()).filter((p) => vigente(p) && !p.archivado).sort(porNombre));
}

/** undefined mientras carga; null si no hay perfil activo. */
export function usePerfilActivo(): Perfil | null | undefined {
  return useLiveQuery(async () => {
    const id = (await db.config.get('perfilActivo'))?.valor;
    const perfil = id ? await db.perfiles.get(id) : undefined;
    return perfil && vigente(perfil) ? perfil : null;
  });
}

export function useCuentas(perfilId: string | undefined): Cuenta[] | undefined {
  return useLiveQuery(
    async () =>
      perfilId
        ? (await db.cuentas.where('perfilId').equals(perfilId).toArray()).filter((c) => vigente(c) && !c.archivada).sort(porNombre)
        : [],
    [perfilId],
  );
}

export function useCategorias(perfilId: string | undefined): Categoria[] | undefined {
  return useLiveQuery(
    async () =>
      perfilId
        ? (await db.categorias.where('perfilId').equals(perfilId).toArray())
            .filter((c) => vigente(c) && !c.archivada)
            .sort(categoriasEnOrden)
        : [],
    [perfilId],
  );
}

/** Todos los movimientos vigentes del perfil (los borrados quedan guardados pero no se traen). */
export function useMovimientos(perfilId: string | undefined): Movimiento[] | undefined {
  return useLiveQuery(
    async () => (perfilId ? (await db.movimientos.where('perfilId').equals(perfilId).toArray()).filter(vigente) : []),
    [perfilId],
  );
}

export function useMovimiento(id: string | undefined): Movimiento | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.movimientos.get(id)) ?? null) : null), [id]);
}

export function useCuenta(id: string | undefined): Cuenta | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.cuentas.get(id)) ?? null) : null), [id]);
}

export function usePerfil(id: string | undefined): Perfil | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.perfiles.get(id)) ?? null) : null), [id]);
}

/** Última cuenta usada en el perfil, para proponerla en la próxima carga. null si no hay. */
export function useUltimaCuenta(perfilId: string | undefined): string | null | undefined {
  return useLiveQuery(
    async () => (perfilId ? ((await db.config.get(`ultimaCuenta:${perfilId}`))?.valor ?? null) : null),
    [perfilId],
  );
}

export type DatosPerfil = {
  perfil: Perfil | null;
  cuentas: Cuenta[];
  categorias: Categoria[];
  movimientos: Movimiento[];
};

/** Todo lo del perfil activo junto. undefined mientras carga. */
export function useDatosPerfilActivo(): DatosPerfil | undefined {
  const perfil = usePerfilActivo();
  const cuentas = useCuentas(perfil?.id);
  const categorias = useCategorias(perfil?.id);
  const movimientos = useMovimientos(perfil?.id);
  if (perfil === undefined || cuentas === undefined || categorias === undefined || movimientos === undefined) return undefined;
  return { perfil, cuentas, categorias, movimientos };
}
