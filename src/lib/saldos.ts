// Cálculos de dinero: funciones puras, sin base de datos ni pantalla, para poder probarlas.
// La fuente de verdad son los movimientos: los saldos se calculan, nunca se guardan.

import type { Cuenta, Movimiento, PorPagar, Programado, Vencimiento } from '../db/tipos';
import { siguienteDespues } from './recurrencias';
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

export type Pendiente = {
  programado: Programado;
  fecha: string;
  importe: number;
  /** null si es un vencimiento futuro calculado al vuelo (todavía no guardado). */
  vencimientoId: string | null;
};

/**
 * Lo pendiente de cada fijo vigente hasta una fecha (inclusive): los vencimientos guardados
 * sin resolver y, para proyectar, los siguientes calculados sin guardarlos.
 */
export function pendientesHasta(programados: Programado[], vencimientos: Vencimiento[], hasta: string): Pendiente[] {
  const porProgramado = new Map<string, Vencimiento[]>();
  for (const v of vencimientos) {
    if (v.borrado) continue;
    const lista = porProgramado.get(v.programadoId) ?? [];
    lista.push(v);
    porProgramado.set(v.programadoId, lista);
  }
  const resultado: Pendiente[] = [];
  for (const p of programados) {
    if (p.borrado || p.archivado) continue;
    const vencs = porProgramado.get(p.id) ?? [];
    let ultima: string | undefined;
    for (const v of vencs) {
      if (!ultima || v.fecha > ultima) ultima = v.fecha;
      if (v.estado === 'pendiente' && v.fecha <= hasta) {
        resultado.push({ programado: p, fecha: v.fecha, importe: v.importe, vencimientoId: v.id });
      }
    }
    // Los siguientes (por ejemplo, las otras semanas de un gasto semanal) se calculan sin guardarse.
    let fecha = ultima ? siguienteDespues(p.fechaAncla, p.frecuencia, ultima) : p.fechaAncla;
    for (let i = 0; fecha <= hasta && i < 400; i++) {
      resultado.push({ programado: p, fecha, importe: p.importe, vencimientoId: null });
      fecha = siguienteDespues(p.fechaAncla, p.frecuencia, fecha);
    }
  }
  return resultado.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

export type Proyeccion = {
  gastosPendientes: number;
  ingresosPendientes: number;
  /** Saldo real + ingresos pendientes − gastos pendientes − deuda de tarjetas. Es una estimación. */
  saldoProyectado: number;
};

/**
 * Proyección por moneda (la de la cuenta habitual de cada fijo), sin convertir entre monedas.
 * `porPagar`: lo anotado «Pendiente de pago» que falta pagar (de cualquier fecha): también se resta.
 */
export function proyeccionPorMoneda(
  resumen: Map<Currency, Resumen>,
  pendientes: Pendiente[],
  monedaDeCuenta: (cuentaId: string) => Currency | undefined,
  porPagar: Pick<PorPagar, 'importe' | 'cuentaId' | 'estado' | 'borrado'>[] = [],
): Map<Currency, Proyeccion> {
  const proy = new Map<Currency, Proyeccion>();
  for (const [moneda, r] of resumen) {
    proy.set(moneda, { gastosPendientes: 0, ingresosPendientes: 0, saldoProyectado: r.saldoReal - r.deudaTarjetas });
  }
  for (const p of pendientes) {
    const moneda = monedaDeCuenta(p.programado.cuentaId);
    const actual = moneda && proy.get(moneda);
    if (!actual) continue;
    if (p.programado.sentido === 'gasto') {
      actual.gastosPendientes += p.importe;
      actual.saldoProyectado -= p.importe;
    } else {
      actual.ingresosPendientes += p.importe;
      actual.saldoProyectado += p.importe;
    }
  }
  for (const d of porPagar) {
    if (d.borrado !== null || d.estado !== 'pendiente') continue;
    const moneda = monedaDeCuenta(d.cuentaId);
    const actual = moneda && proy.get(moneda);
    if (!actual) continue;
    actual.gastosPendientes += d.importe;
    actual.saldoProyectado -= d.importe;
  }
  return proy;
}
