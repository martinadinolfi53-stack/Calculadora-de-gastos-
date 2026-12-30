// Código de 4 números para abrir la app.
//
// El código nunca se guarda tal cual: se guarda una «huella» (PBKDF2 con sal al azar), así quien mire
// el almacenamiento del navegador no lo puede leer. Ojo: esto protege el código, no los datos.
// Los datos de la app siguen guardados sin cifrar en este dispositivo (ver AjustesBloqueo).
//
// Contra probar códigos al azar: después de 5 errores seguidos hay que esperar 30 segundos,
// y cada error más duplica la espera (hasta 15 minutos).

export const LARGO_CODIGO = 4;
const VUELTAS = 150_000;
export const ERRORES_GRATIS = 5;
const ESPERA_BASE = 30_000;
const ESPERA_MAXIMA = 15 * 60_000;

export type CodigoGuardado = { sal: string; huella: string };

const aBase64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const codigoValido = (codigo: string) => new RegExp(`^\\d{${LARGO_CODIGO}}$`).test(codigo);

async function huellaDe(codigo: string, sal: Uint8Array): Promise<string> {
  const clave = await crypto.subtle.importKey('raw', new TextEncoder().encode(codigo), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: VUELTAS }, clave, 256);
  return aBase64(bits);
}

export async function guardarCodigo(codigo: string): Promise<CodigoGuardado> {
  if (!codigoValido(codigo)) throw new Error(`El código tiene que tener ${LARGO_CODIGO} números.`);
  const sal = crypto.getRandomValues(new Uint8Array(16));
  return { sal: aBase64(sal), huella: await huellaDe(codigo, sal) };
}

export async function codigoCorrecto(codigo: string, guardado: CodigoGuardado): Promise<boolean> {
  if (!codigoValido(codigo)) return false;
  const huella = await huellaDe(codigo, deBase64(guardado.sal));
  // Comparación sin cortar al primer carácter distinto.
  let distinto = huella.length ^ guardado.huella.length;
  for (let i = 0; i < huella.length; i++) distinto |= huella.charCodeAt(i) ^ (guardado.huella.charCodeAt(i) || 0);
  return distinto === 0;
}

/** Cuánto hay que esperar (en milisegundos) después de `errores` errores seguidos. */
export function esperaTras(errores: number): number {
  if (errores < ERRORES_GRATIS) return 0;
  return Math.min(ESPERA_BASE * 2 ** (errores - ERRORES_GRATIS), ESPERA_MAXIMA);
}
