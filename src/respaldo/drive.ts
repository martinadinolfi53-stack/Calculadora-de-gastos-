// Copia de respaldo en el Google Drive de la persona.
//
// Cómo se conecta: la app va a la página de Google, la persona elige su cuenta y vuelve con un permiso
// que dura alrededor de una hora (OAuth «implícito», sin servidor propio). Mientras dura, la copia
// se actualiza sola después de cada cambio. Pasada la hora, Google pide un toque más para seguir.
//
// Permiso pedido: drive.file. Con él la app solo ve los archivos que ella misma creó en el Drive;
// no puede leer ni tocar nada más.
//
// En el Drive queda un solo archivo, que se reemplaza en cada copia (Drive guarda las versiones anteriores).

import { CLIENT_ID } from './config';

const ALCANCE = 'https://www.googleapis.com/auth/drive.file';
const ARCHIVO = 'calculadora-de-gastos-respaldo.json';
const CLAVE_PERMISO = 'calc.drive.permiso';
const CLAVE_VUELTA = 'calc.drive.vuelta';

export const configurado = () => CLIENT_ID !== '';

type Permiso = { token: string; vence: number };

/** Adónde vuelve Google: la misma dirección de la app, sin la ruta (#/...). */
const direccionDeVuelta = () => location.origin + location.pathname;

export function permisoVigente(): Permiso | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(CLAVE_PERMISO) ?? 'null') as Permiso | null;
    return p && p.vence > Date.now() + 60_000 ? p : null;
  } catch {
    return null;
  }
}

/** Para después de volver de Google: qué estaba haciendo la persona. */
/** «silencioso»: se pide un permiso nuevo sin mostrar nada; si Google necesita preguntar, vuelve con error. */
/** «desbloquear»: la persona se olvidó el código de la app y entra con su cuenta de Google. */
export type Pendiente = 'conectar' | 'respaldar' | 'restaurar' | 'silencioso' | 'desbloquear';

/**
 * Va a Google a pedir permiso. La página se recarga al volver; ahí `terminarConexion` guarda el permiso.
 * @param pista email de la cuenta ya usada, para no tener que elegirla de nuevo.
 */
export function irAGoogle(pendiente: Pendiente, pista?: string): void {
  const estado = crypto.randomUUID();
  sessionStorage.setItem(CLAVE_VUELTA, JSON.stringify({ estado, ruta: location.hash || '#/', pendiente }));
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: direccionDeVuelta(),
    response_type: 'token',
    scope: ALCANCE,
    include_granted_scopes: 'true',
    state: estado,
  });
  if (pista) params.set('login_hint', pista);
  if (pendiente === 'silencioso') params.set('prompt', 'none');
  // Para desbloquear, Google muestra siempre la elección de cuenta: no entra solo sin que la persona toque.
  if (pendiente === 'desbloquear') params.set('prompt', 'select_account');
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

export type Vuelta = { pendiente: Pendiente; error: string | null };

/**
 * Se llama al abrir la app, antes de mostrar nada. Si se vuelve de Google, guarda el permiso,
 * deja la dirección como estaba (la ruta de la app) y devuelve qué había que hacer.
 */
export function terminarConexion(): Vuelta | null {
  const hash = location.hash.replace(/^#/, '');
  if (!/(^|&)(access_token|error)=/.test(hash)) return null;
  const datos = new URLSearchParams(hash);
  let vuelta: { estado: string; ruta: string; pendiente: Pendiente } | null = null;
  try {
    vuelta = JSON.parse(sessionStorage.getItem(CLAVE_VUELTA) ?? 'null');
  } catch {
    vuelta = null;
  }
  sessionStorage.removeItem(CLAVE_VUELTA);
  // Se borra el permiso de la barra de direcciones para que no quede en el historial.
  history.replaceState(null, '', direccionDeVuelta() + (vuelta?.ruta ?? '#/'));
  if (!vuelta || datos.get('state') !== vuelta.estado) {
    return { pendiente: 'conectar', error: 'No se pudo terminar la conexión con Google. Probá otra vez.' };
  }
  const token = datos.get('access_token');
  if (!token) {
    const cancelo = datos.get('error') === 'access_denied';
    return { pendiente: vuelta.pendiente, error: cancelo ? 'No se dio permiso en Google.' : 'Google no dio permiso. Probá otra vez.' };
  }
  if (!(datos.get('scope') ?? ALCANCE).includes(ALCANCE)) {
    return { pendiente: vuelta.pendiente, error: 'Para guardar la copia hay que marcar el permiso de Google Drive.' };
  }
  const segundos = Number(datos.get('expires_in') ?? 3600);
  sessionStorage.setItem(CLAVE_PERMISO, JSON.stringify({ token, vence: Date.now() + segundos * 1000 }));
  return { pendiente: vuelta.pendiente, error: null };
}

export class SinPermiso extends Error {}
export class NoEncontrado extends Error {}

async function pedir(url: string, init: RequestInit = {}): Promise<Response> {
  const p = permisoVigente();
  if (!p) throw new SinPermiso('Hace falta volver a conectar con Google.');
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${p.token}` } });
  } catch {
    throw new Error('No hay conexión. Revisá internet y probá otra vez.');
  }
  if (r.status === 401) {
    sessionStorage.removeItem(CLAVE_PERMISO);
    throw new SinPermiso('Hace falta volver a conectar con Google.');
  }
  if (r.status === 404) throw new NoEncontrado('No se encontró el archivo en Google Drive.');
  if (!r.ok) throw new Error(`Google Drive respondió con un error (${r.status}). Probá otra vez en un rato.`);
  return r;
}

export type CuentaGoogle = { nombre: string; email: string; foto: string };

/** Nombre, email y foto de la cuenta de Google conectada. */
export async function quienSoy(): Promise<CuentaGoogle> {
  const r = await pedir('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)');
  const { user } = (await r.json()) as { user: { displayName?: string; emailAddress?: string; photoLink?: string } };
  return { nombre: user.displayName ?? '', email: user.emailAddress ?? '', foto: user.photoLink ?? '' };
}

export type ArchivoEnDrive = { id: string; modificado: string };

/** El archivo de respaldo que creó esta app, si existe. */
export async function buscarRespaldo(): Promise<ArchivoEnDrive | null> {
  const q = `name = '${ARCHIVO}' and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id,modifiedTime)', orderBy: 'modifiedTime desc', pageSize: '1' })}`;
  const { files } = (await (await pedir(url)).json()) as { files: { id: string; modifiedTime: string }[] };
  return files[0] ? { id: files[0].id, modificado: files[0].modifiedTime } : null;
}

/** Sube el texto del respaldo: reemplaza el archivo si ya existe, o lo crea. */
export async function subirRespaldo(texto: string, existente: string | null): Promise<ArchivoEnDrive> {
  const limite = `limite${crypto.randomUUID()}`;
  const meta = existente ? {} : { name: ARCHIVO, mimeType: 'application/json' };
  const cuerpo =
    `--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${limite}\r\nContent-Type: application/json\r\n\r\n${texto}\r\n--${limite}--`;
  const url = existente
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existente)}?uploadType=multipart&fields=id,modifiedTime`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';
  const r = await pedir(url, {
    method: existente ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${limite}` },
    body: cuerpo,
  });
  const f = (await r.json()) as { id: string; modifiedTime: string };
  return { id: f.id, modificado: f.modifiedTime };
}

export async function bajarRespaldo(id: string): Promise<string> {
  return (await pedir(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).text();
}

/** Corta el permiso en Google y lo olvida en este dispositivo. */
export async function desconectar(): Promise<void> {
  const p = permisoVigente();
  sessionStorage.removeItem(CLAVE_PERMISO);
  if (p) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(p.token)}`, { method: 'POST' }).catch(() => undefined);
  }
}
