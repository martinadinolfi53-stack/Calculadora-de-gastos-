// Se suma al service worker de la app: al tocar una notificación de «queda poco»,
// abre la app (o la trae al frente) en la ficha de ese producto.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const destino = new URL(self.registration.scope);
  destino.hash = (event.notification.data && event.notification.data.url) || '';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const v of ventanas) {
        if ('focus' in v) {
          v.navigate(destino.href).catch(() => undefined);
          return v.focus();
        }
      }
      return self.clients.openWindow(destino.href);
    }),
  );
});
