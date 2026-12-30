// Face ID, Touch ID o huella a través de una «llave de acceso» (passkey, WebAuthn) del propio dispositivo.
//
// No hay servidor: la llave se crea y se comprueba acá mismo. El celular solo la entrega si la persona
// pasó Face ID (o, si Face ID falla, el código del propio iPhone). La app no ve la cara ni la huella:
// solo recibe un «sí, es la persona dueña de este dispositivo».
//
// En iPhone la llave queda en «Contraseñas» con el nombre de la dirección de la app.

export type LlaveGuardada = { id: string; clavePublica: string | null };

const aBase64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const deBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function hayFaceId(): Promise<boolean> {
  try {
    return Boolean(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch {
    return false;
  }
}

/** Nombre de lo que usa este dispositivo, para los textos. */
export function nombreBiometria(): string {
  const ua = navigator.userAgent;
  if (/iPhone|iPod/.test(ua)) return 'Face ID';
  if (/iPad|Macintosh/.test(ua)) return 'Face ID o Touch ID';
  return 'la huella';
}

/** El celular dice que la persona se identificó (bit «UV» de los datos del autenticador). */
function verificoPersona(datosAutenticador: ArrayBuffer): boolean {
  const banderas = new Uint8Array(datosAutenticador)[32] ?? 0;
  return (banderas & 0x01) !== 0 && (banderas & 0x04) !== 0;
}

function retoCorrecto(clientDataJSON: ArrayBuffer, reto: Uint8Array, tipo: string): boolean {
  try {
    const datos = JSON.parse(new TextDecoder().decode(clientDataJSON)) as { type: string; challenge: string; origin: string };
    const esperado = aBase64(reto).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return datos.type === tipo && datos.challenge === esperado && datos.origin === location.origin;
  } catch {
    return false;
  }
}

/** Crea la llave. El celular pide Face ID en ese momento. */
export async function crearLlave(): Promise<LlaveGuardada> {
  const reto = crypto.getRandomValues(new Uint8Array(32));
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: reto,
      rp: { name: 'Calculadora de gastos' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Calculadora de gastos', displayName: 'Calculadora de gastos' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('No se pudo activar.');
  const r = cred.response as AuthenticatorAttestationResponse;
  if (!retoCorrecto(r.clientDataJSON, reto, 'webauthn.create')) throw new Error('No se pudo activar.');
  const publica = typeof r.getPublicKey === 'function' ? r.getPublicKey() : null;
  return { id: aBase64(cred.rawId), clavePublica: publica ? aBase64(publica) : null };
}

/** Comprueba la firma con la clave pública guardada (cuando el navegador la dio al crear la llave). */
async function firmaCorrecta(llave: LlaveGuardada, r: AuthenticatorAssertionResponse): Promise<boolean> {
  if (!llave.clavePublica) return true;
  try {
    const clave = await crypto.subtle.importKey('spki', deBase64(llave.clavePublica), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const hashCliente = await crypto.subtle.digest('SHA-256', r.clientDataJSON);
    const firmado = new Uint8Array([...new Uint8Array(r.authenticatorData), ...new Uint8Array(hashCliente)]);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, clave, derARaw(new Uint8Array(r.signature)), firmado);
  } catch {
    // Llave RSA u otro formato: alcanza con que el celular haya confirmado a la persona.
    return true;
  }
}

/** La firma ECDSA viene en formato DER; WebCrypto la quiere como r||s de 32 bytes cada uno. */
function derARaw(der: Uint8Array): Uint8Array {
  let i = 2;
  const parte = () => {
    i++; // 0x02
    const largo = der[i++];
    let v = der.slice(i, i + largo);
    i += largo;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const fijo = new Uint8Array(32);
    fijo.set(v, 32 - v.length);
    return fijo;
  };
  const r = parte();
  const s = parte();
  return new Uint8Array([...r, ...s]);
}

export type Resultado = 'ok' | 'cancelado' | 'sin-llave';

/** Pide Face ID. «sin-llave»: la llave ya no está (por ejemplo, se borró de Contraseñas). */
export async function pedirFaceId(llave: LlaveGuardada): Promise<Resultado> {
  const reto = crypto.getRandomValues(new Uint8Array(32));
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: reto,
        allowCredentials: [{ type: 'public-key', id: deBase64(llave.id), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    return (e as DOMException)?.name === 'InvalidStateError' ? 'sin-llave' : 'cancelado';
  }
  if (!cred || aBase64(cred.rawId) !== llave.id) return 'cancelado';
  const r = cred.response as AuthenticatorAssertionResponse;
  if (!verificoPersona(r.authenticatorData) || !retoCorrecto(r.clientDataJSON, reto, 'webauthn.get')) return 'cancelado';
  return (await firmaCorrecta(llave, r)) ? 'ok' : 'cancelado';
}

/** Al apagar Face ID: le avisa al celular que la llave ya no sirve, para que la quite de Contraseñas (si lo permite). */
export function olvidarLlave(llave: LlaveGuardada) {
  const pkc = window.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void>;
  };
  const idUrl = llave.id.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  pkc?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: idUrl }).catch(() => undefined);
}
