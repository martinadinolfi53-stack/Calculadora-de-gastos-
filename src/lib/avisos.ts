// Notificaciones en el celular cuando un producto baja de su mínimo («Avisarme cuando quede poco»).
// Son notificaciones locales: las genera la app en el momento en que se carga un consumo, una venta
// o un ajuste, sin ningún servicio externo y sin costo. Con la app cerrada no llegan (eso necesitaría
// un servidor de notificaciones).
//
// iPhone: solo funcionan si la app se agregó a la pantalla de inicio y se abre desde ahí (iOS 16.4 o más nuevo).
// Por eso se usa el service worker (registration.showNotification) y no `new Notification()`,
// que iPhone no tiene.

export type EstadoAvisos =
  /** Este navegador no puede mostrar notificaciones (en iPhone: la app no está en la pantalla de inicio). */
  | 'no-disponible'
  /** Todavía no se pidió permiso. */
  | 'sin-pedir'
  | 'permitido'
  | 'bloqueado';

export function esIPhone(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function estadoAvisos(): EstadoAvisos {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return 'no-disponible';
  if (Notification.permission === 'granted') return 'permitido';
  if (Notification.permission === 'denied') return 'bloqueado';
  return 'sin-pedir';
}

/** Hay que llamarlo desde un toque de la persona: el celular muestra su propio cartel para permitir. */
export async function pedirPermisoAvisos(): Promise<EstadoAvisos> {
  if (estadoAvisos() === 'no-disponible') return 'no-disponible';
  try {
    await Notification.requestPermission();
  } catch {
    // Navegadores viejos: sin promesa. Se lee el estado igual.
  }
  return estadoAvisos();
}

/**
 * ¿Este movimiento hizo que el producto llegue a su mínimo? Solo avisa al cruzarlo,
 * no en cada consumo siguiente: si ya estaba por debajo, no se repite.
 */
export function cruzoElMinimo(minimo: number | null, antes: number, despues: number): boolean {
  return minimo !== null && antes > minimo && despues <= minimo;
}

/** Muestra la notificación. Si no hay permiso o no se puede, no hace nada (el aviso dentro de la app sigue estando). */
export async function avisarQuedaPoco(productoId: string, titulo: string, texto: string): Promise<boolean> {
  if (estadoAvisos() !== 'permitido') return false;
  try {
    const registro = await navigator.serviceWorker.ready;
    await registro.showNotification(titulo, {
      body: texto,
      // Mismo tag por producto: si llegan dos, la nueva reemplaza a la vieja en vez de apilarse.
      tag: `queda-poco-${productoId}`,
      icon: 'icon-192.png',
      data: { url: `#/mas/stock/${productoId}` },
    });
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}
