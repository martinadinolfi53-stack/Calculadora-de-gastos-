import { useEffect, useState } from 'react';
import { KeyRound, Lock, LockOpen, ScanFace } from 'lucide-react';
import { Notice, Section, TopBar } from '../components/ui';
import { useToast } from '../components/toast';
import { useCopiaDrive } from '../respaldo/automatico';
import { ElegirCodigo, BotonFaceId } from './Bloqueo';
import { activar, cambiarCodigo, desactivar, esElCodigo, MINUTOS_EN_SEGUNDO_PLANO, ponerLlave, useBloqueo } from './estado';
import { crearLlave, hayFaceId, nombreBiometria, pedirFaceId } from './faceid';
import { Teclado } from './Teclado';

type Paso = null | 'nuevo' | 'confirmar-cambio' | 'cambio' | 'confirmar-apagar';

/** Más › Bloqueo: poner o sacar el código y Face ID de este dispositivo. */
export function AjustesBloqueo() {
  const { ajustes } = useBloqueo();
  const copia = useCopiaDrive();
  const { show } = useToast();
  const [paso, setPaso] = useState<Paso>(null);
  const [puedeFaceId, setPuedeFaceId] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bio = nombreBiometria();

  useEffect(() => {
    hayFaceId().then(setPuedeFaceId);
  }, []);

  const encenderFaceId = async () => {
    setError(null);
    try {
      ponerLlave(await crearLlave());
      show(`Listo: ya podés abrir con ${bio}`);
    } catch {
      setError(`No se activó ${bio}. Si cancelaste, probá otra vez. Tu código sigue funcionando.`);
    }
  };

  const salir = () => setPaso(null);
  const cancelar = (
    <button type="button" className="btn-link" onClick={salir}>
      Cancelar
    </button>
  );

  if (paso) {
    const confirmarActual = (despues: () => void) => (
      <Teclado
        titulo="Escribí tu código actual"
        alCompletar={async (c) => {
          if (await esElCodigo(c)) despues();
          else return 'Código incorrecto';
        }}
        extra={
          ajustes?.llave ? (
            <BotonFaceId
              onClick={async () => {
                if (ajustes.llave && (await pedirFaceId(ajustes.llave)) === 'ok') despues();
              }}
            />
          ) : null
        }
        pie={cancelar}
      />
    );
    return (
      <div className="bloqueo" role="dialog" aria-modal="true" aria-label="Código de la app">
        <div className="backdrop" aria-hidden="true" />
        <div className="bloqueo-icono" aria-hidden="true">
          <Lock size={22} />
        </div>
        {paso === 'nuevo' && (
          <ElegirCodigo
            titulo="Elegí un código"
            alElegir={async (c) => {
              await activar(c);
              salir();
              show('Bloqueo activado');
            }}
            pie={cancelar}
          />
        )}
        {paso === 'cambio' && (
          <ElegirCodigo
            titulo="Elegí el código nuevo"
            alElegir={async (c) => {
              await cambiarCodigo(c);
              salir();
              show('Código cambiado');
            }}
            pie={cancelar}
          />
        )}
        {paso === 'confirmar-cambio' && confirmarActual(() => setPaso('cambio'))}
        {paso === 'confirmar-apagar' &&
          confirmarActual(() => {
            desactivar();
            salir();
            show('Bloqueo desactivado');
          })}
      </div>
    );
  }

  return (
    <>
      <TopBar title="Bloqueo" back="/mas" />
      <div className="stack">
        {!ajustes ? (
          <Section title="Pedir un código al abrir">
            <p className="hint" style={{ margin: '0 4px 12px' }}>
              Si alguien agarra tu {/iPad/.test(navigator.userAgent) ? 'iPad' : 'celular'}, no va a poder ver tus cuentas sin el código
              {puedeFaceId ? ` o ${bio}` : ''}. Se pide al abrir la app y al volver a ella después de {MINUTOS_EN_SEGUNDO_PLANO} minuto.
            </p>
            <button type="button" className="btn btn-primary btn-block" onClick={() => setPaso('nuevo')}>
              <KeyRound size={18} /> Poner un código
            </button>
            {puedeFaceId && (
              <p className="hint" style={{ margin: '8px 4px 0' }}>
                Después de elegir el código vas a poder sumar {bio}. El código queda siempre como plan B.
              </p>
            )}
          </Section>
        ) : (
          <>
            <Section title="Bloqueo activado">
              <div className="list glass">
                <div className="row">
                  <span className="row-icon" aria-hidden="true">
                    <ScanFace size={18} />
                  </span>
                  <span className="row-body">
                    <span className="row-title">{bio[0].toUpperCase() + bio.slice(1)}</span>
                    <span className="row-sub">
                      {' · '}
                      {puedeFaceId === false ? 'este dispositivo no lo tiene' : ajustes.llave ? 'activado' : 'apagado'}
                    </span>
                  </span>
                  {puedeFaceId &&
                    (ajustes.llave ? (
                      <button type="button" className="btn" onClick={() => ponerLlave(null)}>
                        Apagar
                      </button>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={encenderFaceId}>
                        Activar
                      </button>
                    ))}
                </div>
                <button type="button" className="row" onClick={() => setPaso('confirmar-cambio')}>
                  <span className="row-icon" aria-hidden="true">
                    <KeyRound size={18} />
                  </span>
                  <span className="row-body">
                    <span className="row-title">Cambiar el código</span>
                  </span>
                </button>
                <button type="button" className="row" onClick={() => setPaso('confirmar-apagar')}>
                  <span className="row-icon" aria-hidden="true">
                    <LockOpen size={18} />
                  </span>
                  <span className="row-body">
                    <span className="row-title">Desactivar el bloqueo</span>
                  </span>
                </button>
              </div>
              {error && (
                <p className="field-error" role="alert" style={{ margin: '8px 4px 0' }}>
                  {error}
                </p>
              )}
            </Section>
            <Section title="Si te olvidás el código">
              <p className="hint" style={{ margin: '0 4px' }}>
                {ajustes.llave
                  ? `Abrís con ${bio}. Y si ${bio} no te reconoce, el dispositivo te pide su propio código.`
                  : copia.cuenta
                    ? `Entrás con tu cuenta de Google (${copia.cuenta.email}) y elegís uno nuevo.`
                    : 'Como no conectaste una cuenta de Google, habría que borrar los datos de este dispositivo. Te conviene conectar Google en Más › Cuenta: así también tenés la copia de tus datos.'}
              </p>
            </Section>
          </>
        )}
        <Section title="Qué protege y qué no">
          <Notice>
            Protege la pantalla: sin el código nadie ve ni cambia tus datos desde la app. No es una caja fuerte: los datos siguen
            guardados en este dispositivo sin cifrar, igual que antes. El bloqueo es de cada dispositivo: si usás la app en el
            celular y en el iPad, ponelo en los dos.
          </Notice>
        </Section>
      </div>
    </>
  );
}
