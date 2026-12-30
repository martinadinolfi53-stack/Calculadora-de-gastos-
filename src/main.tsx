import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { arrancarCopia } from './respaldo/automatico';
import { ConBloqueo } from './bloqueo/Bloqueo';
import { arrancarBloqueo } from './bloqueo/estado';
import './styles/tokens.css';
import './styles/app.css';

// Actualización automática: si hay una versión nueva publicada, se instala y la página
// se recarga sola, en vez de quedarse con la versión vieja guardada en el dispositivo.
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    // Al volver a la app (por ejemplo, después de dejarla en segundo plano) se busca
    // una versión nueva. Solo si no hay un formulario abierto, para no perder lo escrito.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !document.querySelector('.sheet')) {
        registration.update().catch(() => undefined);
      }
    });
  },
});

// Antes de mostrar la app: si se vuelve de Google, se guarda el permiso para la copia en Drive.
// Si hay que ir a buscar un permiso nuevo, la página se va a Google y vuelve sola: no se muestra nada.
if (!arrancarCopia()) {
  arrancarBloqueo();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ConBloqueo>
        <App />
      </ConBloqueo>
    </StrictMode>,
  );
}
