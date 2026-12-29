// Las fechas se manejan como texto AAAA-MM-DD, sin hora,
// para que un gasto del 31 no se corra al 30 por la zona horaria.

export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** true si el texto es una fecha real AAAA-MM-DD (rechaza, por ejemplo, 2026-02-30). */
export function isValidISODate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Mes AAAA-MM de una fecha AAAA-MM-DD. */
export function monthOf(fecha: string): string {
  return fecha.slice(0, 7);
}

/** Suma (o resta) meses a un mes AAAA-MM. */
export function addMonths(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export type Periodo = 'mes' | 'mes-anterior' | 'tres-meses' | 'anio' | 'rango';

/**
 * Rango [desde, hasta] de un período, ambos inclusive, como texto AAAA-MM-DD.
 * Se compara como texto: '…-31' cubre cualquier fin de mes sin importar cuántos días tenga.
 */
export function periodRange(periodo: Periodo, hoy: string, desde = '', hasta = ''): [string, string] {
  const mes = monthOf(hoy);
  switch (periodo) {
    case 'mes':
      return [`${mes}-01`, `${mes}-31`];
    case 'mes-anterior': {
      const anterior = addMonths(mes, -1);
      return [`${anterior}-01`, `${anterior}-31`];
    }
    case 'tres-meses':
      return [`${addMonths(mes, -2)}-01`, `${mes}-31`];
    case 'anio':
      return [`${hoy.slice(0, 4)}-01-01`, `${hoy.slice(0, 4)}-12-31`];
    case 'rango':
      return [desde || '0000-01-01', hasta || '9999-12-31'];
  }
}

const shortFormat = new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short' });
const longFormat = new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short', year: 'numeric' });

/** "2026-12-21" → "21 dic" (o "21 dic 2025" si no es del año actual). */
export function formatDate(fecha: string, hoy: string = todayISO()): string {
  const [y, m, d] = fecha.split('-').map(Number);
  // Mediodía local: así ningún huso horario corre el día.
  const date = new Date(y, m - 1, d, 12);
  const text = (fecha.slice(0, 4) === hoy.slice(0, 4) ? shortFormat : longFormat).format(date);
  return text.replace('.', '');
}

/** Suma (o resta) días a una fecha AAAA-MM-DD. Se calcula en UTC para que el cambio de hora no corra el día. */
export function addDays(fecha: string, n: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + n));
  return date.toISOString().slice(0, 10);
}

/** Días que tiene un mes (mes de 1 a 12). */
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «diciembre» para un mes de este año, «diciembre de 2025» para otro año. */
export function nombreDelMes(mes: string, hoy: string = todayISO()): string {
  const [y, m] = mes.split('-').map(Number);
  const nombre = MESES[m - 1];
  return String(y) === hoy.slice(0, 4) ? nombre : `${nombre} de ${y}`;
}
