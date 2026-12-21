import type { Currency } from '../lib/money';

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
};

export type Config = { clave: string; valor: string };
