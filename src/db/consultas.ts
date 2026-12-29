// Lecturas para las pantallas. useLiveQuery vuelve a consultar sola cuando cambia la base,
// así cualquier pantalla abierta se actualiza apenas se guarda algo.

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './base';
import type { Categoria, Cuenta, Movimiento, MovimientoStock, Perfil, PorPagar, Producto, Programado, Vencimiento } from './tipos';

const vigente = (r: { borrado: string | null }) => r.borrado === null;
const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es');

/** Alfabético, pero «Otros gastos» y «Otros ingresos» siempre al final. */
const categoriasEnOrden = (a: { nombre: string }, b: { nombre: string }) => {
  const otros = (n: string) => (n.startsWith('Otros ') ? 1 : 0);
  return otros(a.nombre) - otros(b.nombre) || porNombre(a, b);
};

/** Perfiles en uso. undefined mientras carga; después, la lista (vacía si no hay). */
export function usePerfiles(): Perfil[] | undefined {
  return useLiveQuery(async () => (await db.perfiles.toArray()).filter((p) => vigente(p) && !p.archivado).sort(porNombre));
}

export function usePerfilesArchivados(): Perfil[] | undefined {
  return useLiveQuery(async () => (await db.perfiles.toArray()).filter((p) => vigente(p) && p.archivado).sort(porNombre));
}

/**
 * Las cuentas y categorías archivadas se traen igual (con su marca): los movimientos viejos
 * las siguen mostrando y los saldos las siguen contando. Para elegir al cargar, usar `paraElegir`.
 */
export function paraElegir<T extends { id: string; archivada: boolean }>(lista: T[], actualId?: string | null): T[] {
  return lista.filter((x) => !x.archivada || x.id === actualId);
}

/** undefined mientras carga; null si no hay perfil activo. */
export function usePerfilActivo(): Perfil | null | undefined {
  return useLiveQuery(async () => {
    const id = (await db.config.get('perfilActivo'))?.valor;
    const perfil = id ? await db.perfiles.get(id) : undefined;
    return perfil && vigente(perfil) ? perfil : null;
  });
}

/** Todas las cuentas vigentes del perfil, archivadas incluidas. */
export function useCuentas(perfilId: string | undefined): Cuenta[] | undefined {
  return useLiveQuery(
    async () =>
      perfilId
        ? (await db.cuentas.where('perfilId').equals(perfilId).toArray()).filter(vigente).sort(porNombre)
        : [],
    [perfilId],
  );
}

/** Todas las categorías vigentes del perfil, archivadas incluidas. */
export function useCategorias(perfilId: string | undefined): Categoria[] | undefined {
  return useLiveQuery(
    async () =>
      perfilId
        ? (await db.categorias.where('perfilId').equals(perfilId).toArray())
            .filter(vigente)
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

export function useCategoria(id: string | undefined): Categoria | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.categorias.get(id)) ?? null) : null), [id]);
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

/** Gastos fijos e ingresos recurrentes vigentes del perfil. */
export function useProgramados(perfilId: string | undefined): Programado[] | undefined {
  return useLiveQuery(
    async () =>
      perfilId
        ? (await db.programados.where('perfilId').equals(perfilId).toArray()).filter((p) => vigente(p) && !p.archivado).sort(porNombre)
        : [],
    [perfilId],
  );
}

/** Todos los vencimientos guardados del perfil (pendientes, pagados y omitidos). */
export function useVencimientos(perfilId: string | undefined): Vencimiento[] | undefined {
  return useLiveQuery(
    async () => (perfilId ? (await db.vencimientos.where('perfilId').equals(perfilId).toArray()).filter(vigente) : []),
    [perfilId],
  );
}

export function useProgramado(id: string | undefined): Programado | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.programados.get(id)) ?? null) : null), [id]);
}

export function useVencimiento(id: string | undefined): Vencimiento | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.vencimientos.get(id)) ?? null) : null), [id]);
}

/** Productos del perfil, archivados incluidos (con su marca). */
export function useProductos(perfilId: string | undefined): Producto[] | undefined {
  return useLiveQuery(
    async () => (perfilId ? (await db.productos.where('perfilId').equals(perfilId).toArray()).filter(vigente).sort(porNombre) : []),
    [perfilId],
  );
}

export function useProducto(id: string | undefined): Producto | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.productos.get(id)) ?? null) : null), [id]);
}

/** Movimientos de stock vigentes del perfil. */
export function useStock(perfilId: string | undefined): MovimientoStock[] | undefined {
  return useLiveQuery(
    async () => (perfilId ? (await db.stock.where('perfilId').equals(perfilId).toArray()).filter(vigente) : []),
    [perfilId],
  );
}

export function useMovimientoStock(id: string | undefined): MovimientoStock | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.stock.get(id)) ?? null) : null), [id]);
}

/** Todo lo anotado «Pendiente de pago» del perfil (pendiente y pagado), sin lo borrado. */
export function usePorPagar(perfilId: string | undefined): PorPagar[] | undefined {
  return useLiveQuery(
    async () => (perfilId ? (await db.porPagar.where('perfilId').equals(perfilId).toArray()).filter(vigente) : []),
    [perfilId],
  );
}

export function useUnPorPagar(id: string | undefined): PorPagar | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.porPagar.get(id)) ?? null) : null), [id]);
}

export type DatosPerfil = {
  perfil: Perfil | null;
  cuentas: Cuenta[];
  categorias: Categoria[];
  movimientos: Movimiento[];
  programados: Programado[];
  vencimientos: Vencimiento[];
  porPagar: PorPagar[];
};

/** Todo lo del perfil activo junto. undefined mientras carga. */
export function useDatosPerfilActivo(): DatosPerfil | undefined {
  const perfil = usePerfilActivo();
  const cuentas = useCuentas(perfil?.id);
  const categorias = useCategorias(perfil?.id);
  const movimientos = useMovimientos(perfil?.id);
  const programados = useProgramados(perfil?.id);
  const vencimientos = useVencimientos(perfil?.id);
  const porPagar = usePorPagar(perfil?.id);
  if (
    perfil === undefined ||
    cuentas === undefined ||
    categorias === undefined ||
    movimientos === undefined ||
    programados === undefined ||
    vencimientos === undefined ||
    porPagar === undefined
  ) {
    return undefined;
  }
  return { perfil, cuentas, categorias, movimientos, programados, vencimientos, porPagar };
}
