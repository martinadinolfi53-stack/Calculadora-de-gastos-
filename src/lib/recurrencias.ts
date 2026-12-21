// Fechas de los gastos fijos e ingresos recurrentes: funciones puras, sin base ni pantalla.
// Cada vencimiento se calcula desde la fecha ancla (el primero), nunca desde el anterior:
// así un alquiler del 31 vence el 31 de enero, el 28 de febrero y vuelve al 31 de marzo.

import { addDays, daysInMonth } from './dates';

export type Unidad = 'dias' | 'semanas' | 'meses';
export type Frecuencia = { unidad: Unidad; cada: number };

export type Periodicidad =
  | 'semanal'
  | 'quincenal'
  | 'mensual'
  | 'bimestral'
  | 'trimestral'
  | 'semestral'
  | 'anual'
  | 'personalizado';

export const PERIODICIDADES: { id: Periodicidad; nombre: string; frecuencia?: Frecuencia }[] = [
  { id: 'semanal', nombre: 'Semanal', frecuencia: { unidad: 'dias', cada: 7 } },
  { id: 'quincenal', nombre: 'Cada 15 días', frecuencia: { unidad: 'dias', cada: 15 } },
  { id: 'mensual', nombre: 'Mensual', frecuencia: { unidad: 'meses', cada: 1 } },
  { id: 'bimestral', nombre: 'Bimestral', frecuencia: { unidad: 'meses', cada: 2 } },
  { id: 'trimestral', nombre: 'Trimestral', frecuencia: { unidad: 'meses', cada: 3 } },
  { id: 'semestral', nombre: 'Semestral', frecuencia: { unidad: 'meses', cada: 6 } },
  { id: 'anual', nombre: 'Anual', frecuencia: { unidad: 'meses', cada: 12 } },
  { id: 'personalizado', nombre: 'Personalizado' },
];

/** Frecuencia de una periodicidad; la personalizada usa la que eligió la persona. */
export function frecuenciaDe(periodicidad: Periodicidad, personalizada?: Frecuencia): Frecuencia | null {
  const fija = PERIODICIDADES.find((p) => p.id === periodicidad);
  if (!fija) return null;
  return fija.frecuencia ?? personalizada ?? null;
}

/** «Mensual», «Cada 3 semanas»… para mostrar. */
export function describirFrecuencia(periodicidad: Periodicidad, frecuencia: Frecuencia): string {
  if (periodicidad !== 'personalizado') return PERIODICIDADES.find((p) => p.id === periodicidad)?.nombre ?? '';
  const { cada, unidad } = frecuencia;
  const nombres: Record<Unidad, [string, string]> = { dias: ['día', 'días'], semanas: ['semana', 'semanas'], meses: ['mes', 'meses'] };
  return cada === 1 ? `Cada ${nombres[unidad][0]}` : `Cada ${cada} ${nombres[unidad][1]}`;
}

/** Vencimiento número k (0 es la fecha ancla). */
export function ocurrencia(ancla: string, f: Frecuencia, k: number): string {
  if (f.unidad === 'dias') return addDays(ancla, k * f.cada);
  if (f.unidad === 'semanas') return addDays(ancla, k * f.cada * 7);
  const [y, m, d] = ancla.split('-').map(Number);
  const total = y * 12 + (m - 1) + k * f.cada;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  // Si el mes no tiene ese día (31 de febrero), vence el último día del mes.
  const dd = Math.min(d, daysInMonth(yy, mm));
  return `${String(yy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/** Primer vencimiento estrictamente posterior a «fecha» (o la ancla, si es posterior). */
export function siguienteDespues(ancla: string, f: Frecuencia, fecha: string): string {
  if (ancla > fecha) return ancla;
  // Estimación directa en vez de recorrer uno por uno, y después se ajusta.
  const [ya, ma, da] = ancla.split('-').map(Number);
  const [yf, mf, df] = fecha.split('-').map(Number);
  let k: number;
  if (f.unidad === 'meses') {
    k = Math.floor(((yf - ya) * 12 + (mf - ma)) / f.cada);
  } else {
    const dias = (Date.UTC(yf, mf - 1, df) - Date.UTC(ya, ma - 1, da)) / 86_400_000;
    k = Math.floor(dias / (f.cada * (f.unidad === 'semanas' ? 7 : 1)));
  }
  k = Math.max(0, k - 1);
  while (ocurrencia(ancla, f, k) <= fecha) k++;
  return ocurrencia(ancla, f, k);
}

export type Urgencia = 'vencidos' | 'semana' | 'mes' | 'despues';

export const URGENCIAS: { id: Urgencia; titulo: string }[] = [
  { id: 'vencidos', titulo: 'Vencidos' },
  { id: 'semana', titulo: 'Esta semana' },
  { id: 'mes', titulo: 'Este mes' },
  { id: 'despues', titulo: 'Más adelante' },
];

/** En qué grupo va un vencimiento pendiente: vencido, próximos 7 días, resto del mes o después. */
export function urgenciaDe(fecha: string, hoy: string): Urgencia {
  if (fecha < hoy) return 'vencidos';
  if (fecha <= addDays(hoy, 6)) return 'semana';
  if (fecha.slice(0, 7) === hoy.slice(0, 7)) return 'mes';
  return 'despues';
}
