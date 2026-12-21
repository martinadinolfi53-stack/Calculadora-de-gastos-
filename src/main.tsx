import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
