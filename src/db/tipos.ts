import type { Currency } from '../lib/money';
import type { Frecuencia, Periodicidad } from '../lib/recurrencias';

// Campos que llevan todas las tablas (salvo Configuración) para un sync futuro:
// id único, cuándo se creó y modificó, y marca de borrado lógico.
export type Registro = {
  id: string;
  /** Fecha y hora ISO de creación. */
  creado: string;
  /** Fecha y hora ISO del último cambio. */
  modificado: string;
  /** Fecha y hora ISO del borrado lógico; null si está vigente. */
  borrado: string | null;
};

export type TipoPerfil = 'personal' | 'negocio';

export type Perfil = Registro & {
  nombre: string;
  tipo: TipoPerfil;
  /** Tono (0 a 360) del color del perfil: tiñe el fondo de la app. */
  color: number;
  icono: string;
  /** Foto propia del perfil (JPEG chico como data URL); si no hay, se muestra el ícono. */
  foto?: string | null;
  moneda: Currency;
  archivado: boolean;
};

export type TipoCuenta = 'banco' | 'efectivo' | 'billetera' | 'ahorro' | 'credito';

export type Cuenta = Registro & {
  perfilId: string;
  nombre: string;
  tipo: TipoCuenta;
  moneda: Currency;
  /** Centésimos. En una tarjeta de crédito es negativo: representa deuda. */
  saldoInicial: number;
  fechaSaldoInicial: string;
  archivada: boolean;
};

export type ClaseCategoria = 'gasto' | 'ingreso';

export type Categoria = Registro & {
  perfilId: string;
  nombre: string;
  clase: ClaseCategoria;
  archivada: boolean;
};

/** Por ahora gastos e ingresos; las transferencias se suman en la Fase 6. */
export type ClaseMovimiento = 'gasto' | 'ingreso';

export type Movimiento = Registro & {
  perfilId: string;
  cuentaId: string;
  clase: ClaseMovimiento;
  /** Centésimos, siempre positivo: la clase define si suma o resta. */
  importe: number;
  /** AAAA-MM-DD */
  fecha: string;
  concepto: string;
  categoriaId: string | null;
  descripcion: string;
  observaciones: string;
  /** Si es el pago de un gasto fijo (o el cobro de un ingreso recurrente): de cuál y de qué vencimiento. */
  programadoId?: string | null;
  vencimientoId?: string | null;
  /** Si se anotó junto con una compra o venta de stock: cuál. */
  stockId?: string | null;
  /** Si es el pago de algo que se había anotado «Pendiente de pago»: cuál. */
  porPagarId?: string | null;
};

/**
 * Un gasto que ya se hizo pero todavía no se pagó (por ejemplo, pan que el proveedor cobra a fin de mes).
 * Mientras está pendiente no toca ningún saldo: recién al pagarlo se crea el movimiento.
 */
export type PorPagar = Registro & {
  perfilId: string;
  /** Centésimos que se deben. Al pagar se puede pagar otro importe: lo pagado está en el movimiento. */
  importe: number;
  /** AAAA-MM-DD: cuándo se hizo el gasto (se recibió la mercadería), no cuándo se paga. */
  fecha: string;
  /** Proveedor o concepto: los pendientes del mismo se agrupan para pagarlos juntos. */
  concepto: string;
  /** Cuenta con la que se piensa pagar: se propone al pagar y define la moneda. */
  cuentaId: string;
  categoriaId: string | null;
  descripcion: string;
  observaciones: string;
  /** Si entró mercadería al stock en el mismo paso: cuál. */
  stockId: string | null;
  estado: 'pendiente' | 'pagado';
  /** El gasto con que se pagó; null mientras está pendiente. */
  movimientoId: string | null;
};

/** Gasto fijo (sentido gasto) o ingreso recurrente (sentido ingreso). Nunca mueve saldos por sí solo. */
export type Programado = Registro & {
  perfilId: string;
  sentido: ClaseMovimiento;
  nombre: string;
  /** Centésimos: importe estimado de cada vencimiento. */
  importe: number;
  /** Cuenta habitual: la que se propone al confirmar. */
  cuentaId: string;
  categoriaId: string | null;
  periodicidad: Periodicidad;
  frecuencia: Frecuencia;
  /** AAAA-MM-DD: desde acá se calculan todos los vencimientos. */
  fechaAncla: string;
  observaciones: string;
  archivado: boolean;
};

/** «Vencido» no se guarda: es un pendiente con fecha pasada. */
export type EstadoVencimiento = 'pendiente' | 'pagado' | 'omitido';

export type Vencimiento = Registro & {
  programadoId: string;
  perfilId: string;
  /** AAAA-MM-DD */
  fecha: string;
  /** Centésimos esperados. Lo realmente pagado está en el movimiento. */
  importe: number;
  /** Nombre al momento: si después se renombra el fijo, el historial no cambia. */
  nombre: string;
  estado: EstadoVencimiento;
  movimientoId: string | null;
};

/** Producto o insumo de un perfil de negocio. Su stock no se guarda: se suma desde sus movimientos. */
export type Producto = Registro & {
  perfilId: string;
  nombre: string;
  /** Una de UNIDADES (lib/cantidades) o una escrita a mano. No cambia si ya tiene movimientos. */
  unidad: string;
  /** Milésimas. Por debajo de esto se avisa «queda poco»; null si no se quiere aviso. */
  minimo: number | null;
  /**
   * Cómo se compra, si no es por la unidad del producto: «maple» que trae 30 unidades.
   * equivale: milésimas de la unidad del producto que trae cada una (30 unidades → 30000).
   * El stock siempre se guarda en la unidad del producto.
   */
  presentacion?: Presentacion | null;
  archivado: boolean;
};

export type Presentacion = { nombre: string; equivale: number };

/** Compra (entra), uso o consumo (sale sin plata), venta (sale) o ajuste por conteo, pérdida o rotura (entra o sale). */
export type TipoStock = 'compra' | 'uso' | 'venta' | 'ajuste';

export type MovimientoStock = Registro & {
  perfilId: string;
  productoId: string;
  tipo: TipoStock;
  /** Milésimas con signo: positivo entra, negativo sale. */
  cantidad: number;
  /** AAAA-MM-DD */
  fecha: string;
  nota: string;
  /** El gasto (compra) o ingreso (venta) que se anotó en el mismo paso; null si no se anotó plata. */
  movimientoId: string | null;
  /** Si al borrarlo se borró también su gasto o ingreso: Deshacer recupera solo ese caso. */
  plataBorradaJunto?: boolean;
  /** Si la compra quedó «Pendiente de pago»: lo que se debe por ella. */
  porPagarId?: string | null;
};

export type Config = { clave: string; valor: string };
