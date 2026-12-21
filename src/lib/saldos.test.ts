import { describe, expect, it } from 'vitest';
import type { Cuenta, Movimiento } from '../db/tipos';
import { filtrarMovimientos, netoPorMoneda, resumenPorMoneda } from './saldos';
import { addMonths, formatDate, isValidISODate, periodRange } from './dates';

const base = { creado: '2026-12-01T10:00:00.000Z', modificado: '2026-12-01T10:00:00.000Z', borrado: null };

const cuenta = (id: string, extra: Partial<Cuenta> = {}): Cuenta => ({
  ...base,
  id,
  perfilId: 'p',
  nombre: id,
  tipo: 'banco',
  moneda: 'UYU',
  saldoInicial: 0,
  fechaSaldoInicial: '2026-12-01',
  archivada: false,
  ...extra,
});

let n = 0;
const mov = (extra: Partial<Movimiento>): Movimiento => ({
  ...base,
  id: `m${n++}`,
  perfilId: 'p',
  cuentaId: 'itau',
  clase: 'gasto',
  importe: 1000,
  fecha: '2026-12-10',
  concepto: 'Ta-Ta',
  categoriaId: null,
  descripcion: '',
  observaciones: '',
  ...extra,
});

describe('resumenPorMoneda', () => {
  it('separa pesos y dólares sin convertir', () => {
    const cuentas = [cuenta('itau', { saldoInicial: 100_000 }), cuenta('usd', { moneda: 'USD', saldoInicial: 50_000 })];
    const movs = [mov({ importe: 1_000 }), mov({ cuentaId: 'usd', clase: 'ingreso', importe: 2_000 })];
    const r = resumenPorMoneda(cuentas, movs, '2026-12');
    expect(r.get('UYU')).toEqual({ saldoReal: 99_000, deudaTarjetas: 0, ingresosMes: 0, gastosMes: 1_000 });
    expect(r.get('USD')).toEqual({ saldoReal: 52_000, deudaTarjetas: 0, ingresosMes: 2_000, gastosMes: 0 });
  });

  it('solo cuenta en el mes los movimientos de ese mes, pero el saldo los incluye todos', () => {
    const movs = [mov({ fecha: '2026-11-30', importe: 500 }), mov({ fecha: '2026-12-01', importe: 300 })];
    const r = resumenPorMoneda([cuenta('itau', { saldoInicial: 10_000 })], movs, '2026-12').get('UYU')!;
    expect(r.gastosMes).toBe(300);
    expect(r.saldoReal).toBe(9_200);
  });

  it('ignora movimientos borrados', () => {
    const movs = [mov({ importe: 500, borrado: '2026-12-11T00:00:00.000Z' })];
    expect(resumenPorMoneda([cuenta('itau')], movs, '2026-12').get('UYU')!.gastosMes).toBe(0);
  });
});

describe('filtrarMovimientos', () => {
  const movs = [
    mov({ concepto: 'UTE', fecha: '2026-12-02', categoriaId: 'servicios' }),
    mov({ concepto: 'Sueldo', clase: 'ingreso', fecha: '2026-12-05' }),
    mov({ concepto: 'Farmacia', fecha: '2026-11-20', descripcion: 'remedios' }),
    mov({ concepto: 'Ute vieja', fecha: '2026-10-02' }),
  ];
  const hoy = '2026-12-21';
  const conceptos = (r: Movimiento[]) => r.map((m) => m.concepto);

  it('combina tipo, período y texto', () => {
    expect(conceptos(filtrarMovimientos(movs, { texto: 'ute', tipo: 'gastos', periodo: 'mes' }, hoy))).toEqual(['UTE']);
    expect(conceptos(filtrarMovimientos(movs, { texto: 'ute', tipo: 'gastos', periodo: 'tres-meses' }, hoy))).toEqual(['UTE', 'Ute vieja']);
    expect(conceptos(filtrarMovimientos(movs, { texto: '', tipo: 'ingresos', periodo: 'anio' }, hoy))).toEqual(['Sueldo']);
  });

  it('busca sin importar tildes y también en descripción y nombres asociados', () => {
    expect(conceptos(filtrarMovimientos(movs, { texto: 'REMEDIOS', tipo: 'todos', periodo: 'anio' }, hoy))).toEqual(['Farmacia']);
    const nombres = (m: Movimiento) => (m.categoriaId === 'servicios' ? ['Servicios'] : []);
    expect(conceptos(filtrarMovimientos(movs, { texto: 'servícios', tipo: 'todos', periodo: 'anio' }, hoy, nombres))).toEqual(['UTE']);
  });

  it('el rango incluye los dos extremos', () => {
    const r = filtrarMovimientos(movs, { texto: '', tipo: 'todos', periodo: 'rango', desde: '2026-11-20', hasta: '2026-12-02' }, hoy);
    expect(conceptos(r)).toEqual(['UTE', 'Farmacia']);
  });

  it('el neto separa monedas', () => {
    const t = netoPorMoneda([mov({ importe: 1000 }), mov({ clase: 'ingreso', importe: 300 })], () => 'UYU');
    expect(t.get('UYU')).toBe(-700);
  });
});

describe('fechas', () => {
  it('valida fechas reales', () => {
    expect(isValidISODate('2028-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
  });

  it('suma meses cruzando el año', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-11', 2)).toBe('2027-01');
  });

  it('el mes anterior de enero es diciembre del año pasado', () => {
    expect(periodRange('mes-anterior', '2026-01-15')).toEqual(['2025-12-01', '2025-12-31']);
  });

  it('muestra fechas cortas', () => {
    expect(formatDate('2026-12-21', '2026-12-21')).toBe('21 dic');
    expect(formatDate('2025-03-05', '2026-12-21')).toBe('5 mar 2025');
  });
});
