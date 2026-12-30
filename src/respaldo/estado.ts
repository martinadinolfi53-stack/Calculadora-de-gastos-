// Qué le dice a la persona el cartel principal de «Respaldo y datos».
// Sale siempre del estado real de la copia: nunca dice «guardados» si no lo están.

import type { EstadoCopia } from './automatico';

export type Tono = 'ok' | 'aviso' | 'trabajando';

/** Qué hace el botón principal del cartel, si hay que resolver algo. */
export type Accion = 'conectar' | 'renovar' | 'guardar';

export type Cartel = {
  tono: Tono;
  titulo: string;
  detalle: string;
  accion?: { tipo: Accion; texto: string };
};

/**
 * Arma el cartel a partir del estado de la copia.
 * `cuando` convierte la fecha de la última copia en texto («hoy 13:20»).
 * `enLinea` dice si hay internet (navigator.onLine).
 */
export function cartelDeCopia(c: EstadoCopia, cuando: (iso: string) => string, enLinea: boolean): Cartel {
  if (!c.configurado) {
    return {
      tono: 'aviso',
      titulo: 'Tus datos están solo en este dispositivo',
      detalle: 'La copia en Google Drive todavía no está disponible en esta versión de la app.',
    };
  }
  if (!c.cuenta) {
    return {
      tono: 'aviso',
      titulo: 'Tus datos están solo en este dispositivo',
      detalle:
        'Si se rompe, lo perdés o borrás los datos del navegador, se pierden. Guardá una copia en tu Google Drive: después se actualiza sola.',
      accion: { tipo: 'conectar', texto: 'Guardar copia en mi Google Drive' },
    };
  }
  if (c.trabajando === 'conectando') {
    return { tono: 'trabajando', titulo: 'Conectando con tu Google Drive…', detalle: 'Esperá un momento.' };
  }
  if (c.trabajando === 'guardando') {
    return { tono: 'trabajando', titulo: 'Guardando la copia…', detalle: 'Se está guardando en tu Google Drive.' };
  }
  if (c.trabajando === 'restaurando') {
    return { tono: 'trabajando', titulo: 'Recuperando tus datos…', detalle: 'Trayendo la copia de tu Google Drive.' };
  }
  // La hora termina en «a. m.»: no se le agrega otro punto.
  const ultima = c.ultimaCopia ? `Última copia en tu Drive: ${cuando(c.ultimaCopia)}` : 'Todavía no hay ninguna copia en tu Drive.';
  if (c.faltaPermiso) {
    return {
      tono: 'aviso',
      titulo: 'Falta un toque para seguir guardando',
      detalle: `Google pide que confirmes de nuevo. ${ultima}`,
      accion: { tipo: 'renovar', texto: 'Confirmar con Google' },
    };
  }
  if (c.error) {
    return {
      tono: 'aviso',
      titulo: 'No se pudo guardar la copia',
      detalle: `${c.error} ${ultima}`,
      accion: { tipo: 'guardar', texto: 'Probar de nuevo' },
    };
  }
  if (c.pendiente) {
    return enLinea
      ? {
          tono: 'aviso',
          titulo: 'Hay cambios sin guardar en tu Drive',
          detalle: ultima,
          accion: { tipo: 'guardar', texto: 'Guardar ahora' },
        }
      : {
          tono: 'aviso',
          titulo: 'Hay cambios sin guardar en tu Drive',
          detalle: `No hay internet: se guardan solos cuando vuelva. ${ultima}`,
        };
  }
  if (!c.ultimaCopia) {
    return {
      tono: 'aviso',
      titulo: 'Todavía no hay copia en tu Drive',
      detalle: 'Guardala ahora; después se actualiza sola con cada cambio.',
      accion: { tipo: 'guardar', texto: 'Guardar ahora' },
    };
  }
  return {
    tono: 'ok',
    titulo: 'Tus datos están guardados',
    detalle: `Se actualiza sola con cada cambio. Última copia en tu Google Drive: ${cuando(c.ultimaCopia)}`,
  };
}
