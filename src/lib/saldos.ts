// Cálculos de dinero: funciones puras, sin base de datos ni pantalla, para poder probarlas.
// La fuente de verdad son los movimientos: los saldos se calculan, nunca se guardan.

import type { Cuenta, Movimiento } from '../db/tipos';
import type { Currency } from './money';
import { monthOf } from './dates';
import type { Periodo } from './dates';
import { periodRange } from './dates';

const vigente = (r: { borrado: string | null }) => r.borrado === null;

/** Cuánto mueve un movimiento el saldo de su cuenta: el gasto resta, el ingreso suma. */
export function efecto(m: Pick<Movimiento, 'clase' | 'importe'>): number {
  return m.clase === 'gasto' ? -m.importe : m.importe;
}

/** Saldo = saldo inicial + ingresos − gastos de esa cuenta, sin contar movimientos borrados. */
export function saldoCuenta(cuenta: Cuenta, movimientos: Movimiento[]): number {
  let saldo = cuenta.saldoInicial;
  for (const m of movimientos) {
    if (m.cuentaId === cuenta.id && vigente(m)) saldo += efecto(m);
  }
  return saldo;
}

/** Saldo de cada cuenta, por id, recorriendo los movimientos una sola vez. */
export function saldosPorCuenta(cuentas: Cuenta[], movimientos: Movimiento[]): Map<string, number> {
  const saldos = new Map(cuentas.map((c) => [c.id, c.saldoInicial]));
  for (const m of movimientos) {
    const actual = saldos.get(m.cuentaId);
    if (actual !== undefined && vigente(m)) saldos.set(m.cuentaId, actual + efecto(m));
  }
  return saldos;
}

export type Resumen = {
  /** Plata disponible: suma de cuentas que no son tarjeta de crédito. */
  saldoReal: number;
  /** Lo que se debe en tarjetas de crédito, como número positivo. */
  deudaTarjetas: number;
  ingresosMes: number;
  gastosMes: number;
};

/**
 * Resumen de un perfil por moneda, sin convertir entre monedas.
 * Solo aparecen las monedas que tienen alguna cuenta.
 */
export function resumenPorMoneda(
  cuentas: Cuenta[],
  movimientos: Movimiento[],
  mes: string,
): Map<Currency, Resumen> {
  const resumen = new Map<Currency, Resumen>();
  const de = (moneda: Currency) => {
    let r = resumen.get(moneda);
    if (!r) {
      r = { saldoReal: 0, deudaTarjetas: 0, ingresosMes: 0, gastosMes: 0 };
      resumen.set(moneda, r);
    }
    return r;
  };

  const vigentes = cuentas.filter(vigente);
  const saldos = saldosPorCuenta(vigentes, movimientos);
  const monedaDe = new Map(vigentes.map((c) => [c.id, c.moneda]));

  for (const c of vigentes) {
    const saldo = saldos.get(c.id)!;
    const r = de(c.moneda);
    // Una tarjeta en negativo es deuda; si quedó a favor, ese saldo sí es plata disponible.
    if (c.tipo === 'credito' && saldo < 0) r.deudaTarjetas -= saldo;
    else r.saldoReal += saldo;
  }

  for (const m of movimientos) {
    const moneda = monedaDe.get(m.cuentaId);
    if (!moneda || !vigente(m) || monthOf(m.fecha) !== mes) continue;
    if (m.clase === 'gasto') de(moneda).gastosMes += m.importe;
    else de(moneda).ingresosMes += m.importe;
  }
  return resumen;
}

export type Filtros = {
  texto: string;
  tipo: 'todos' | 'gastos' | 'ingresos' | 'transferencias';
  periodo: Periodo;
  desde?: string;
  hasta?: string;
};

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Aplica todos los filtros juntos (se combinan) y ordena del más nuevo al más viejo.
 * El texto busca en concepto, descripción, observaciones y en los nombres que se pasen
 * (categoría, cuenta), sin importar mayúsculas ni tildes.
 */
export function filtrarMovimientos(
  movimientos: Movimiento[],
  filtros: Filtros,
  hoy: string,
  nombres: (m: Movimiento) => string[] = () => [],
): Movimiento[] {
  const [desde, hasta] = periodRange(filtros.periodo, hoy, filtros.desde, filtros.hasta);
  const texto = normalizar(filtros.texto);
  return movimientos
    .filter((m) => {
      if (!vigente(m)) return false;
      if (filtros.tipo === 'gastos' && m.clase !== 'gasto') return false;
      if (filtros.tipo === 'ingresos' && m.clase !== 'ingreso') return false;
      // Las transferencias se registran desde la Fase 6: hoy ese filtro no encuentra nada.
      if (filtros.tipo === 'transferencias') return false;
      if (m.fecha < desde || m.fecha > hasta) return false;
      if (texto) {
        const campos = [m.concepto, m.descripcion, m.observaciones, ...nombres(m)];
        if (!campos.some((c) => normalizar(c).includes(texto))) return false;
      }
      return true;
    })
    .sort(ordenarRecientes);
}

/** Más nuevo primero: por fecha y, en el mismo día, por cuándo se cargó. */
export function ordenarRecientes(a: Movimiento, b: Movimiento): number {
  if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
  return a.creado < b.creado ? 1 : a.creado > b.creado ? -1 : 0;
}

/** Suma neta (ingresos − gastos) de una lista, separada por moneda. */
export function netoPorMoneda(movimientos: Movimiento[], monedaDe: (m: Movimiento) => Currency): Map<Currency, number> {
  const totales = new Map<Currency, number>();
  for (const m of movimientos) {
    const moneda = monedaDe(m);
    totales.set(moneda, (totales.get(moneda) ?? 0) + efecto(m));
  }
  return totales;
}
