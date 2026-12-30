import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ScanFace, Lock } from 'lucide-react';
import { db } from '../db/base';
import { resultadoVerificacion, useCopiaDrive, verificarConGoogle } from '../respaldo/automatico';
import { cambiarCodigo, desactivar, desbloquear, desbloquearPorGoogle, probarCodigo, useBloqueo } from './estado';
import { nombreBiometria, pedirFaceId } from './faceid';
import { Teclado } from './Teclado';

function esperaEnPalabras(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s} segundos`;
  const m = Math.ceil(s / 60);
  return m === 1 ? '1 minuto' : `${m} minutos`;
}

/** Botón de Face ID para la esquina del teclado. */
export function BotonFaceId({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="tecla tecla-sin-fondo" onClick={onClick} aria-label={`Abrir con ${nombreBiometria()}`}>
      <ScanFace size={30} />
    </button>
  );
}

/** Cuenta regresiva mientras hay que esperar por demasiados errores. */
function useFaltan(hasta: number): number {
  const [ahora, setAhora] = useState(Date.now);
  useEffect(() => {
    if (hasta <= ahora) return;
    const t = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [hasta, ahora]);
  return Math.max(0, hasta - ahora);
}

type Paso = 'codigo' | 'olvido' | 'borrar' | 'verificando';

function PantallaBloqueo() {
  const { ajustes, fallos } = useBloqueo();
  const copia = useCopiaDrive();
  const [paso, setPaso] = useState<Paso>(() => (resultadoVerificacion() ? 'verificando' : 'codigo'));
  const [aviso, setAviso] = useState<string | null>(null);
  const faltan = useFaltan(fallos.hasta);
  const llave = ajustes?.llave ?? null;

  const usarFaceId = async () => {
    if (!llave) return;
    if ((await pedirFaceId(llave)) === 'ok') desbloquear();
  };

  // Al aparecer, se pide Face ID solo. Si el celular no lo deja sin un toque, queda el botón.
  const yaPidio = useRef(false);
  useEffect(() => {
    if (paso === 'codigo' && llave && !yaPidio.current) {
      yaPidio.current = true;
      usarFaceId();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paso]);

  // Vuelta de Google por «Olvidé el código».
  useEffect(() => {
    const v = resultadoVerificacion();
    if (!v) return;
    v.then((ok) => {
      if (ok) desbloquearPorGoogle();
      else {
        setAviso('No se pudo confirmar tu cuenta de Google. Tiene que ser la misma que guarda la copia de tus datos.');
        setPaso('olvido');
      }
    });
  }, []);

  if (paso === 'verificando') {
    return (
      <div className="teclado">
        <h1>Confirmando tu cuenta…</h1>
      </div>
    );
  }

  if (paso === 'borrar') {
    return (
      <div className="teclado teclado-mensaje">
        <h1>¿Borrar todo lo de este dispositivo?</h1>
        <p className="teclado-texto">
          Se borran tus perfiles, cuentas y movimientos de este dispositivo, y se quita el código. No se puede deshacer. Si guardaste un
          archivo de respaldo, después lo podés restaurar desde Más › Respaldo y datos.
        </p>
        <button
          type="button"
          className="btn btn-danger btn-block"
          onClick={async () => {
            desactivar();
            await db.delete();
            location.reload();
          }}
        >
          Sí, borrar todo
        </button>
        <button type="button" className="btn btn-block" onClick={() => setPaso('olvido')}>
          No, volver
        </button>
      </div>
    );
  }

  if (paso === 'olvido') {
    return (
      <div className="teclado teclado-mensaje">
        <h1>¿Te olvidaste el código?</h1>
        {aviso && (
          <p className="teclado-error" role="alert">
            {aviso}
          </p>
        )}
        {llave && (
          <>
            <p className="teclado-texto">Podés abrir con {nombreBiometria()}. Si no te reconoce, el dispositivo te pide su propio código.</p>
            <button type="button" className="btn btn-primary btn-block" onClick={usarFaceId}>
              <ScanFace size={20} /> Abrir con {nombreBiometria()}
            </button>
          </>
        )}
        {copia.cuenta ? (
          <>
            <p className="teclado-texto">
              Entrá con la cuenta de Google que guarda la copia de tus datos ({copia.cuenta.email}) y elegí un código nuevo.
            </p>
            <button type="button" className={`btn btn-block ${llave ? '' : 'btn-primary'}`} onClick={() => verificarConGoogle()}>
              Entrar con Google
            </button>
          </>
        ) : (
          !llave && (
            <>
              <p className="teclado-texto">
                Como no hay una cuenta de Google conectada, la única salida es borrar los datos de este dispositivo y empezar de nuevo.
              </p>
              <button type="button" className="btn btn-danger btn-block" onClick={() => setPaso('borrar')}>
                Borrar los datos de este dispositivo
              </button>
            </>
          )
        )}
        <button type="button" className="btn btn-block" onClick={() => setPaso('codigo')}>
          Volver a probar el código
        </button>
      </div>
    );
  }

  return (
    <Teclado
      titulo="Calculadora de gastos"
      texto={faltan > 0 ? `Demasiados intentos. Esperá ${esperaEnPalabras(faltan)}.` : llave ? `Usá ${nombreBiometria()} o tu código` : 'Escribí tu código'}
      trabado={faltan > 0}
      alCompletar={async (codigo) => {
        const r = await probarCodigo(codigo);
        if (r.ok) return;
        return r.espera ? `Código incorrecto. Esperá ${esperaEnPalabras(r.espera)}.` : 'Código incorrecto';
      }}
      extra={llave ? <BotonFaceId onClick={usarFaceId} /> : null}
      pie={
        <button type="button" className="btn-link" onClick={() => setPaso('olvido')}>
          Olvidé el código
        </button>
      }
    />
  );
}

/** Elegir un código nuevo: se escribe dos veces para no equivocarse. */
export function ElegirCodigo({ titulo, alElegir, pie }: { titulo: string; alElegir: (codigo: string) => Promise<void>; pie?: ReactNode }) {
  const [primero, setPrimero] = useState<string | null>(null);
  const [noCoinciden, setNoCoinciden] = useState(false);
  return (
    <Teclado
      key={`${primero ?? 'nuevo'}-${noCoinciden}`}
      titulo={primero ? 'Repetí el código' : titulo}
      texto={noCoinciden && !primero ? 'No coincidían. Empezá de nuevo.' : 'Son 4 números. Te los va a pedir cada vez que abras la app.'}
      alCompletar={async (codigo) => {
        if (!primero) {
          setNoCoinciden(false);
          setPrimero(codigo);
          return;
        }
        if (codigo !== primero) {
          setNoCoinciden(true);
          setPrimero(null);
          return;
        }
        await alElegir(codigo);
      }}
      pie={pie}
    />
  );
}

/**
 * Envuelve a toda la app. Si el bloqueo está activo, al abrir no se muestra nada de la app hasta desbloquear.
 * Si se bloquea al volver de segundo plano, la app queda debajo sin perder lo que estaba escrito, pero tapada
 * y sin poder tocarse.
 */
export function ConBloqueo({ children }: { children: ReactNode }) {
  const { bloqueada, elegirNuevo } = useBloqueo();
  const [abrio, setAbrio] = useState(!bloqueada);
  const app = useRef<HTMLDivElement>(null);
  if (!bloqueada && !abrio) setAbrio(true);
  const tapada = bloqueada || elegirNuevo;

  useLayoutEffect(() => {
    if (!app.current) return;
    if (tapada) app.current.setAttribute('inert', '');
    else app.current.removeAttribute('inert');
  }, [tapada, abrio]);

  return (
    <>
      {abrio && (
        <div ref={app} aria-hidden={tapada || undefined}>
          {children}
        </div>
      )}
      {tapada && (
        <div className="bloqueo" role="dialog" aria-modal="true" aria-label="App bloqueada">
          <div className="backdrop" aria-hidden="true" />
          <div className="bloqueo-icono" aria-hidden="true">
            <Lock size={22} />
          </div>
          {bloqueada ? <PantallaBloqueo /> : <ElegirCodigo titulo="Elegí un código nuevo" alElegir={cambiarCodigo} />}
        </div>
      )}
    </>
  );
}
