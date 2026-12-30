import { Cloud, Smartphone } from 'lucide-react';
import { bienvenidaPendiente, conectar, useCopiaDrive, usarSinCuenta } from '../respaldo/automatico';

/**
 * Lo primero que se ve al abrir la app sin sesión: entrar con Google (la copia en Drive)
 * o seguir sin cuenta. Lo que ya está cargado en el celular no se toca en ningún caso.
 */
export function Bienvenida() {
  const c = useCopiaDrive();
  const entrando = c.trabajando === 'conectando';
  return (
    <div className="layout bienvenida">
      <div className="backdrop" aria-hidden="true" />
      <main className="bienvenida-caja glass stack">
        <img className="bienvenida-logo" src="icon-192.png" alt="" width={72} height={72} />
        <h1>Calculadora de gastos</h1>
        <p className="hint">Tus finanzas personales y las de tu negocio, en un solo lugar.</p>

        <button type="button" className="btn btn-primary btn-block" onClick={conectar} disabled={entrando}>
          {entrando ? 'Entrando…' : 'Continuar con Google'}
        </button>
        <div className="bienvenida-nota">
          <Cloud size={16} aria-hidden="true" />
          <span>
            Se guarda una copia en tu Google Drive y se actualiza sola. Si cambiás de celular, entrás con tu cuenta y
            recuperás todo.
          </span>
        </div>

        <button type="button" className="btn btn-block" onClick={usarSinCuenta} disabled={entrando}>
          Usar sin cuenta
        </button>
        <div className="bienvenida-nota">
          <Smartphone size={16} aria-hidden="true" />
          <span>Los datos quedan solo en este celular. Podés iniciar sesión cuando quieras desde Más › Cuenta.</span>
        </div>

        {c.error && (
          <p className="hint" role="alert">
            {c.error}
          </p>
        )}
      </main>
    </div>
  );
}

export { bienvenidaPendiente };
