// Bloqueo de la app con código y, si el dispositivo lo tiene, Face ID.
//
// Se guarda en este dispositivo (localStorage), no en la copia de Drive: cada celular o iPad
// tiene su propio bloqueo. Así, al restaurar una copia en un aparato nuevo nadie queda afuera.
//
// Cuándo se pide: al abrir la app y al volver a ella después de 1 minuto en segundo plano.
// Si la página solo se recargó (por ejemplo, al volver de Google o por una versión nueva) poco después
// de haberla abierto, no se vuelve a pedir.

import { useSyncExternalStore } from 'react';
import { codigoCorrecto, esperaTras, guardarCodigo } from './codigo';
import type { CodigoGuardado } from './codigo';
import { olvidarLlave } from './faceid';
import type { LlaveGuardada } from './faceid';

const CLAVE = 'calc.bloqueo';
const CLAVE_SESION = 'calc.bloqueo.visto';
const CLAVE_FALLOS = 'calc.bloqueo.fallos';
export const MINUTOS_EN_SEGUNDO_PLANO = 1;
const GRACIA = MINUTOS_EN_SEGUNDO_PLANO * 60_000;

export type Ajustes = { codigo: CodigoGuardado; llave: LlaveGuardada | null };
type Fallos = { cantidad: number; hasta: number };

function leerAjustes(): Ajustes | null {
  try {
    const a = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Ajustes | null;
    return a?.codigo?.huella ? a : null;
  } catch {
    return null;
  }
}

function leerFallos(): Fallos {
  try {
    return (JSON.parse(localStorage.getItem(CLAVE_FALLOS) ?? 'null') as Fallos | null) ?? { cantidad: 0, hasta: 0 };
  } catch {
    return { cantidad: 0, hasta: 0 };
  }
}

/** Se vio la app abierta hace poco en esta misma pestaña (recarga, vuelta de Google). */
function vistaHacePoco(): boolean {
  const visto = Number(sessionStorage.getItem(CLAVE_SESION) ?? 0);
  return visto > 0 && Date.now() - visto < GRACIA;
}

export type EstadoBloqueo = {
  ajustes: Ajustes | null;
  bloqueada: boolean;
  /** Después de entrar con Google por olvido del código: hay que elegir uno nuevo. */
  elegirNuevo: boolean;
  fallos: Fallos;
};

const ajustesIniciales = leerAjustes();
let estado: EstadoBloqueo = {
  ajustes: ajustesIniciales,
  bloqueada: ajustesIniciales !== null && !vistaHacePoco(),
  elegirNuevo: false,
  fallos: leerFallos(),
};
const oyentes = new Set<() => void>();

function cambiar(parte: Partial<EstadoBloqueo>) {
  estado = { ...estado, ...parte };
  oyentes.forEach((f) => f());
}

export const leerEstado = () => estado;

export function useBloqueo(): EstadoBloqueo {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => estado,
  );
}

function guardar(ajustes: Ajustes | null) {
  if (ajustes) localStorage.setItem(CLAVE, JSON.stringify(ajustes));
  else localStorage.removeItem(CLAVE);
  cambiar({ ajustes });
}

function anotarFallos(fallos: Fallos) {
  localStorage.setItem(CLAVE_FALLOS, JSON.stringify(fallos));
  cambiar({ fallos });
}

function marcarVista() {
  if (!estado.bloqueada) sessionStorage.setItem(CLAVE_SESION, String(Date.now()));
}

export function desbloquear() {
  anotarFallos({ cantidad: 0, hasta: 0 });
  cambiar({ bloqueada: false });
  marcarVista();
}

export type Intento = { ok: true } | { ok: false; espera: number };

/** Prueba un código en la pantalla de bloqueo. */
export async function probarCodigo(codigo: string): Promise<Intento> {
  const { ajustes, fallos } = estado;
  if (!ajustes) return { ok: true };
  if (fallos.hasta > Date.now()) return { ok: false, espera: fallos.hasta - Date.now() };
  if (await codigoCorrecto(codigo, ajustes.codigo)) {
    desbloquear();
    return { ok: true };
  }
  const cantidad = fallos.cantidad + 1;
  const espera = esperaTras(cantidad);
  anotarFallos({ cantidad, hasta: espera ? Date.now() + espera : 0 });
  return { ok: false, espera };
}

/** Comprueba el código sin desbloquear ni contar errores (para cambiar ajustes desde adentro). */
export async function esElCodigo(codigo: string): Promise<boolean> {
  return estado.ajustes ? codigoCorrecto(codigo, estado.ajustes.codigo) : false;
}

export async function activar(codigo: string) {
  guardar({ codigo: await guardarCodigo(codigo), llave: null });
  marcarVista();
}

export async function cambiarCodigo(codigo: string) {
  if (!estado.ajustes) return activar(codigo);
  guardar({ ...estado.ajustes, codigo: await guardarCodigo(codigo) });
  cambiar({ elegirNuevo: false });
}

export function ponerLlave(llave: LlaveGuardada | null) {
  if (!estado.ajustes) return;
  if (!llave && estado.ajustes.llave) olvidarLlave(estado.ajustes.llave);
  guardar({ ...estado.ajustes, llave });
}

export function desactivar() {
  if (estado.ajustes?.llave) olvidarLlave(estado.ajustes.llave);
  guardar(null);
  anotarFallos({ cantidad: 0, hasta: 0 });
}

/** Entró con la cuenta de Google conectada porque se olvidó el código: abre y pide elegir uno nuevo. */
export function desbloquearPorGoogle() {
  desbloquear();
  cambiar({ elegirNuevo: true });
}

/** Se llama una vez al abrir la app. */
export function arrancarBloqueo() {
  let oculta: number | null = null;
  const alOcultar = () => {
    if (!estado.ajustes) return;
    marcarVista();
    oculta = Date.now();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      alOcultar();
      return;
    }
    if (estado.ajustes && oculta !== null && Date.now() - oculta >= GRACIA) cambiar({ bloqueada: true });
    oculta = null;
  });
  window.addEventListener('pagehide', alOcultar);
  // Mientras está abierta, se anota cada tanto que se está usando (para no pedirlo al recargar).
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && estado.ajustes) marcarVista();
  }, 15_000);
}
