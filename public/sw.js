// Service worker de Vení: solo muestra los avisos de nuevas citas (no guarda nada en caché).

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = { body: e.data?.text() };
  }
  // Solo se abren páginas de Vení.
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/panel';
  e.waitUntil(
    self.registration.showNotification(data.title || 'Vení', {
      body: data.body || 'Tienes una nueva cita.',
      icon: '/img/icon-192.png',
      badge: '/img/icon-192.png',
      tag: data.tag || undefined,
      renotify: !!data.tag, // con la misma etiqueta, que vuelva a sonar en vez de reemplazarse en silencio
      vibrate: [200, 100, 200],
      timestamp: Date.now(),
      data: { url },
      lang: 'es',
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/panel', self.location.origin).href;
  e.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const isPanel = new URL(url).pathname === '/panel';
      const panel = wins.find((w) => (isPanel ? new URL(w.url).pathname === '/panel' : true));
      if (panel) {
        await panel.focus();
        return panel.navigate(url).catch(() => {});
      }
      return self.clients.openWindow(url);
    })(),
  );
});
