import { CircleUserRound } from 'lucide-react';
import { Notice, Section, TopBar } from '../components/ui';
import { conectar, desconectar, useCopiaDrive } from '../respaldo/automatico';

/** Más › Cuenta: con qué cuenta de Google se entró, o el botón para entrar. */
export function Cuenta() {
  const c = useCopiaDrive();
  const ocupado = c.trabajando !== 'no';

  if (!c.configurado) {
    return (
      <>
        <TopBar title="Cuenta" back="/mas" />
        <Notice>El inicio de sesión con Google todavía no está disponible en esta versión.</Notice>
      </>
    );
  }

  return (
    <>
      <TopBar title="Cuenta" back="/mas" />
      <div className="stack">
        {c.cuenta ? (
          <Section title="Sesión iniciada">
            <div className="card glass stack">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                {c.cuenta.foto ? (
                  <img className="cuenta-foto cuenta-foto-grande" src={c.cuenta.foto} alt="" referrerPolicy="no-referrer" />
                ) : (
                  <span className="row-icon" aria-hidden="true">
                    <CircleUserRound size={22} />
                  </span>
                )}
                <div className="row-body">
                  <div className="row-title">{c.cuenta.nombre || c.cuenta.email}</div>
                  <div className="row-sub">{c.cuenta.email}</div>
                </div>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                Con tu cuenta se guarda una copia de todo en tu Google Drive. El estado de la copia está en Más › Respaldo y
                datos.
              </p>
              <button type="button" className="btn btn-danger" onClick={() => desconectar()} disabled={ocupado}>
                Cerrar sesión
              </button>
              <p className="hint" style={{ margin: 0 }}>
                Al cerrar sesión tus datos siguen en este celular y la copia queda en tu Drive, pero deja de actualizarse.
              </p>
            </div>
          </Section>
        ) : (
          <Section title="Sin sesión">
            <div className="card glass stack">
              <p style={{ margin: 0 }}>
                Iniciá sesión con Google para guardar una copia automática en tu Drive. Si ya tenés una copia de otro
                celular, se suma a lo que hay acá: no se borra nada.
              </p>
              {c.error && (
                <p className="hint" role="alert">
                  {c.error}
                </p>
              )}
              <button type="button" className="btn btn-primary" onClick={conectar} disabled={ocupado}>
                {c.trabajando === 'conectando' ? 'Entrando…' : 'Iniciar sesión con Google'}
              </button>
            </div>
          </Section>
        )}
      </div>
    </>
  );
}
