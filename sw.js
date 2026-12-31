// Alerts for Laurie's page. It shows what arrives and opens the page when it's tapped. Nothing is stored or served from here.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let note = {};
  try { note = e.data.json(); } catch { /* still has to show something */ }
  const { title = 'Pells week', body = 'Open your page to see what’s new.', url = '/coach', tag, count } = note;
  e.waitUntil(Promise.all([
    self.registration.showNotification(title, { body, tag, renotify: !!tag, data: { url }, icon: '/assets/img/icon-192.png' }),
    count === undefined || !self.navigator.setAppBadge ? null : self.navigator.setAppBadge(count).catch(() => {}),
    self.clients.matchAll({ type: 'window' }).then((all) => all.forEach((c) => c.postMessage('news'))),
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/coach', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (all) => {
    const c = all.find((x) => new URL(x.url).pathname === '/coach');
    if (!c) return self.clients.openWindow(url);
    c.postMessage({ open: new URL(url).searchParams.get('r') });
    return c.focus();
  }));
});
