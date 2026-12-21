import { describe, expect, it } from 'vitest';
import { describirFrecuencia, ocurrencia, siguienteDespues } from './recurrencias';

const mensual = { unidad: 'meses', cada: 1 } as const;

describe('vencimientos', () => {
  it('un alquiler del 31 vence el último día de febrero y vuelve al 31 en marzo', () => {
    expect([0, 1, 2, 3].map((k) => ocurrencia('2027-01-31', mensual, k))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });

  it('en año bisiesto febrero tiene 29', () => {
    expect(ocurrencia('2028-01-31', mensual, 1)).toBe('2028-02-29');
    expect(ocurrencia('2028-02-29', { unidad: 'meses', cada: 12 }, 1)).toBe('2029-02-28');
    expect(ocurrencia('2028-02-29', { unidad: 'meses', cada: 12 }, 4)).toBe('2032-02-29');
  });

  it('bimestral cruza el año', () => {
    expect(ocurrencia('2026-11-15', { unidad: 'meses', cada: 2 }, 1)).toBe('2027-01-15');
    expect(ocurrencia('2026-11-15', { unidad: 'meses', cada: 2 }, 6)).toBe('2027-11-15');
  });

  it('semanal y cada 15 días suman días, también al cruzar meses y años', () => {
    expect(ocurrencia('2026-12-28', { unidad: 'dias', cada: 7 }, 1)).toBe('2027-01-04');
    expect(ocurrencia('2026-12-21', { unidad: 'dias', cada: 15 }, 1)).toBe('2027-01-05');
    expect(ocurrencia('2026-12-21', { unidad: 'semanas', cada: 2 }, 1)).toBe('2027-01-04');
  });

  it('el siguiente es estrictamente posterior y se calcula desde la ancla', () => {
    expect(siguienteDespues('2027-01-31', mensual, '2027-02-28')).toBe('2027-03-31');
    expect(siguienteDespues('2027-01-31', mensual, '2027-02-27')).toBe('2027-02-28');
    expect(siguienteDespues('2027-01-31', mensual, '2026-12-01')).toBe('2027-01-31');
    expect(siguienteDespues('2026-01-05', { unidad: 'dias', cada: 7 }, '2026-12-21')).toBe('2026-12-28');
  });

  it('describe la periodicidad en palabras', () => {
    expect(describirFrecuencia('mensual', mensual)).toBe('Mensual');
    expect(describirFrecuencia('personalizado', { unidad: 'semanas', cada: 3 })).toBe('Cada 3 semanas');
    expect(describirFrecuencia('personalizado', { unidad: 'meses', cada: 1 })).toBe('Cada mes');
  });
});

describe('urgencia', () => {
  it('agrupa en vencidos, esta semana, este mes y más adelante', async () => {
    const { urgenciaDe } = await import('./recurrencias');
    const hoy = '2026-12-10';
    expect(urgenciaDe('2026-12-09', hoy)).toBe('vencidos');
    expect(urgenciaDe('2026-12-10', hoy)).toBe('semana');
    expect(urgenciaDe('2026-12-16', hoy)).toBe('semana');
    expect(urgenciaDe('2026-12-17', hoy)).toBe('mes');
    expect(urgenciaDe('2027-01-02', hoy)).toBe('despues');
    // A fin de mes, los primeros días del mes siguiente igual son «esta semana».
    expect(urgenciaDe('2027-01-02', '2026-12-30')).toBe('semana');
  });
});
