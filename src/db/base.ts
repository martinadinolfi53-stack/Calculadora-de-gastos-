import Dexie from 'dexie';
import type { EntityTable } from 'dexie';
import type { Categoria, Config, Cuenta, Movimiento, MovimientoStock, Perfil, Producto, Programado, Vencimiento } from './tipos';

/**
 * Base de datos local (IndexedDB) a través de Dexie.
 * Cada cambio de estructura suma una versión nueva; nunca se edita una versión ya publicada,
 * así los datos de quien ya usa la app se migran solos.
 */
export class BaseFinanzas extends Dexie {
  perfiles!: EntityTable<Perfil, 'id'>;
  cuentas!: EntityTable<Cuenta, 'id'>;
  categorias!: EntityTable<Categoria, 'id'>;
  movimientos!: EntityTable<Movimiento, 'id'>;
  config!: EntityTable<Config, 'clave'>;
  programados!: EntityTable<Programado, 'id'>;
  vencimientos!: EntityTable<Vencimiento, 'id'>;
  productos!: EntityTable<Producto, 'id'>;
  stock!: EntityTable<MovimientoStock, 'id'>;

  constructor(nombre = 'calculadora-de-gastos') {
    super(nombre);
    this.version(1).stores({
      perfiles: 'id',
      cuentas: 'id, perfilId',
      categorias: 'id, perfilId',
      movimientos: 'id, perfilId, cuentaId, [perfilId+fecha]',
      config: 'clave',
    });
    // Fase 4: gastos fijos e ingresos recurrentes. Solo suma tablas: lo ya guardado queda igual.
    // El índice único [programadoId+fecha] hace imposible guardar dos veces el mismo vencimiento.
    this.version(2).stores({
      programados: 'id, perfilId',
      vencimientos: 'id, perfilId, programadoId, &[programadoId+fecha]',
    });
    // Stock de los perfiles de negocio. Solo suma tablas: lo ya guardado queda igual.
    this.version(3).stores({
      productos: 'id, perfilId',
      stock: 'id, perfilId, productoId',
    });
  }
}

export const db = new BaseFinanzas();
