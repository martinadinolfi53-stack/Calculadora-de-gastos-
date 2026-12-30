// Copia automática en Google Drive. Las pantallas leen el estado con useCopiaDrive().
//
// Cuándo se guarda la copia: unos segundos después de cada cambio (un gasto, un movimiento de stock, lo que sea).
// Si no hay internet, queda anotado que falta y se guarda cuando vuelve la conexión.
//
// El permiso de Google dura alrededor de una hora. Cuando vence y hay cambios sin copiar, al abrir la app
// se pide uno nuevo yendo a Google sin preguntar nada (si la persona ya dio permiso antes, vuelve sola en un segundo).
// Si Google pide confirmar algo, la pantalla avisa con un botón.
//
// La primera vez que se conecta («vincular»): si en el Drive ya hay una copia (por ejemplo, de otro celular),
// primero se suma a lo de este dispositivo y después se guarda todo junto. Así nunca se pisa nada.

import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import { db } from '../db/base';
import { armarRespaldo, leerRespaldo, restaurarRespaldo } from './respaldo';
import * as drive from './drive';
import type { CuentaGoogle, Vuelta } from './drive';

/** Cambiar a false si se prefiere que la copia se haga solo con el botón «Guardar copia ahora». */
export const COPIA_AUTOMATICA = true;

const CLAVE = 'calc.drive';

type Guardado = {
  cuenta: CuentaGoogle | null;
  archivoId: string | null;
  ultimaCopia: string | null;
  /** Hubo cambios después de la última copia. */
  pendiente: boolean;
};

export type EstadoCopia = Guardado & {
  configurado: boolean;
  trabajando: 'no' | 'guardando' | 'restaurando' | 'conectando';
  /** El permiso venció y Google necesita que la persona toque algo. */
  faltaPermiso: boolean;
  error: string | null;
  aviso: string | null;
};

function leer(): Guardado {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Guardado | null;
    if (g) return g;
  } catch {
    // datos rotos: se arranca de cero
  }
  return { cuenta: null, archivoId: null, ultimaCopia: null, pendiente: false };
}

let estado: EstadoCopia = { ...leer(), configurado: drive.configurado(), trabajando: 'no', faltaPermiso: false, error: null, aviso: null };
const oyentes = new Set<() => void>();

function cambiar(parte: Partial<EstadoCopia>) {
  estado = { ...estado, ...parte };
  const { cuenta, archivoId, ultimaCopia, pendiente } = estado;
  try {
    localStorage.setItem(CLAVE, JSON.stringify({ cuenta, archivoId, ultimaCopia, pendiente }));
  } catch {
    // sin espacio: se sigue igual
  }
  oyentes.forEach((f) => f());
}

export function useCopiaDrive(): EstadoCopia {
  return useSyncExternalStore(
    (f) => {
      oyentes.add(f);
      return () => oyentes.delete(f);
    },
    () => estado,
  );
}

const conectado = () => estado.cuenta !== null;

function mensaje(e: unknown): string {
  return (e as Error)?.message || 'Algo salió mal. Probá otra vez.';
}

let enCurso: Promise<void> | null = null;
let otraVez = false;

/** Guarda la copia ahora. Si ya se está guardando, deja anotada otra vuelta. */
export function guardarCopia(): Promise<void> {
  if (!conectado()) return Promise.resolve();
  if (enCurso) {
    otraVez = true;
    return enCurso;
  }
  enCurso = (async () => {
    try {
      do {
        otraVez = false;
        if (!drive.permisoVigente()) {
          cambiar({ faltaPermiso: true });
          return;
        }
        cambiar({ trabajando: 'guardando', error: null, pendiente: false });
        const texto = JSON.stringify(await armarRespaldo(db));
        let archivo;
        try {
          archivo = await drive.subirRespaldo(texto, estado.archivoId);
        } catch (e) {
          // Si la persona borró el archivo del Drive, se crea uno nuevo.
          if (!(e instanceof drive.NoEncontrado)) throw e;
          archivo = await drive.subirRespaldo(texto, null);
        }
        cambiar({ archivoId: archivo.id, ultimaCopia: archivo.modificado, faltaPermiso: false });
      } while (otraVez);
    } catch (e) {
      cambiar({ pendiente: true, ...(e instanceof drive.SinPermiso ? { faltaPermiso: true } : { error: mensaje(e) }) });
    } finally {
      cambiar({ trabajando: 'no' });
      enCurso = null;
    }
  })();
  return enCurso;
}

/** Trae la copia del Drive y la suma a lo de este dispositivo. Devuelve cuántos registros sumó o actualizó. */
async function traerCopia(): Promise<number | null> {
  const archivo = await drive.buscarRespaldo();
  if (!archivo) return null;
  cambiar({ archivoId: archivo.id });
  return restaurarRespaldo(db, leerRespaldo(await drive.bajarRespaldo(archivo.id)));
}

/** Al volver de Google con permiso: termina lo que la persona había pedido. */
async function seguir(vuelta: Vuelta) {
  if (vuelta.error) {
    // Pedido sin preguntar que Google no pudo resolver solo: no es un error, solo falta un toque.
    cambiar(vuelta.pendiente === 'silencioso' ? { faltaPermiso: true } : { error: vuelta.error });
    return;
  }
  try {
    if (!conectado() || vuelta.pendiente === 'conectar') {
      cambiar({ trabajando: 'conectando' });
      const cuenta = await drive.quienSoy();
      cambiar({ cuenta, faltaPermiso: false });
      const sumados = await traerCopia();
      if (sumados) cambiar({ aviso: `Se sumaron ${sumados} datos de la copia que ya tenías en tu Drive.` });
      await guardarCopia();
      return;
    }
    if (vuelta.pendiente === 'restaurar') {
      await restaurarDesdeDrive();
      return;
    }
    cambiar({ faltaPermiso: false });
    await guardarCopia();
  } catch (e) {
    cambiar({ error: mensaje(e), trabajando: 'no' });
  }
}

/** Para el bloqueo: «Olvidé el código» va a Google con la cuenta conectada. */
export function verificarConGoogle() {
  drive.irAGoogle('desbloquear', estado.cuenta?.email);
}

let verificacion: Promise<boolean> | null = null;

/** Si se volvió de Google para desbloquear: si la cuenta elegida es la conectada. null si no se volvió de eso. */
export const resultadoVerificacion = () => verificacion;

async function verificarCuenta(vuelta: Vuelta): Promise<boolean> {
  if (vuelta.error || !estado.cuenta?.email) return false;
  try {
    const cuenta = await drive.quienSoy();
    return cuenta.email.toLowerCase() === estado.cuenta.email.toLowerCase();
  } catch {
    return false;
  }
}

export function conectar() {
  drive.irAGoogle('conectar', estado.cuenta?.email);
}

// ---- Pantalla de bienvenida ----
// Se muestra al abrir la app mientras no haya sesión con Google y la persona no haya elegido «Usar sin cuenta».
const CLAVE_BIENVENIDA = 'calc.bienvenida';

export function bienvenidaPendiente(): boolean {
  if (!drive.configurado() || estado.cuenta) return false;
  try {
    return localStorage.getItem(CLAVE_BIENVENIDA) !== 'vista';
  } catch {
    return false;
  }
}

/** «Usar sin cuenta»: no se vuelve a mostrar la bienvenida. Se puede iniciar sesión después desde Más › Cuenta. */
export function usarSinCuenta() {
  try {
    localStorage.setItem(CLAVE_BIENVENIDA, 'vista');
  } catch {
    // sin espacio: se vuelve a mostrar la próxima vez, no pasa nada
  }
  cambiar({ error: null });
}

/** Pide un permiso nuevo (la persona tocó «Seguir guardando»). */
export function renovarPermiso() {
  drive.irAGoogle('respaldar', estado.cuenta?.email);
}

export async function restaurarDesdeDrive(): Promise<void> {
  if (!drive.permisoVigente()) {
    drive.irAGoogle('restaurar', estado.cuenta?.email);
    return;
  }
  cambiar({ trabajando: 'restaurando', error: null, aviso: null });
  try {
    const sumados = await traerCopia();
    cambiar({
      aviso:
        sumados === null
          ? 'Todavía no hay ninguna copia en tu Drive.'
          : sumados === 0
            ? 'Este dispositivo ya tenía todo lo de la copia.'
            : `Listo: se sumaron ${sumados} datos de la copia.`,
    });
  } catch (e) {
    cambiar({ error: mensaje(e) });
  } finally {
    cambiar({ trabajando: 'no' });
  }
}

/** Deja de guardar copias. La copia que ya está en el Drive queda ahí. */
export async function desconectar(): Promise<void> {
  await drive.desconectar();
  cambiar({ cuenta: null, archivoId: null, ultimaCopia: null, pendiente: false, faltaPermiso: false, error: null, aviso: null });
}

export const cerrarAviso = () => cambiar({ aviso: null, error: null });

/**
 * Se llama una vez al abrir la app, antes de mostrarla.
 * Devuelve true si se fue a Google a buscar un permiso nuevo (la página se va a recargar).
 */
export function arrancarCopia(): boolean {
  if (!drive.configurado()) return false;
  const vuelta = drive.terminarConexion();
  if (vuelta?.pendiente === 'desbloquear') {
    verificacion = verificarCuenta(vuelta);
  } else if (vuelta) {
    seguir(vuelta);
  } else if (COPIA_AUTOMATICA && conectado() && estado.pendiente && !drive.permisoVigente() && navigator.onLine) {
    // Quedaron cambios sin copiar y el permiso venció: se pide otro sin preguntar, una sola vez por sesión.
    if (!sessionStorage.getItem('calc.drive.intento')) {
      sessionStorage.setItem('calc.drive.intento', '1');
      drive.irAGoogle('silencioso', estado.cuenta?.email);
      return true;
    }
    cambiar({ faltaPermiso: true });
  }
  if (COPIA_AUTOMATICA) escucharCambios();
  return false;
}

let espera: number | undefined;
function escucharCambios() {
  // Cualquier cambio en los datos (no en las preferencias del dispositivo) agenda una copia.
  Dexie.on('storagemutated', (partes) => {
    if (!conectado() || estado.trabajando === 'restaurando') return;
    const tocaDatos = Object.keys(partes).some((k) => !/^idb:\/\/[^/]+\/config(\/|$)/.test(k));
    if (!tocaDatos) return;
    if (!estado.pendiente) cambiar({ pendiente: true });
    window.clearTimeout(espera);
    espera = window.setTimeout(() => guardarCopia(), 4000);
  });
  window.addEventListener('online', () => {
    if (conectado() && estado.pendiente) guardarCopia();
  });
  // Al salir de la app (pasarla a segundo plano), se guarda enseguida lo que falte.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && conectado() && estado.pendiente) {
      window.clearTimeout(espera);
      guardarCopia();
    }
  });
}
