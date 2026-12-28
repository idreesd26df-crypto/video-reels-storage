// Video Library service worker: opens the app with no connection, and shows push alerts.
// It caches the app's own files only. Library data always comes live from Supabase.
const CACHE = 'vl-app-v7';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './icons/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('vl-app-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, embeds and thumbnails go straight to the network
  if (req.mode === 'navigate') {
    // Pages: try the network, fall back to the saved app shell (also when a Share opens the app offline)
    // Only the app itself is kept as the shell: the /download page (or any other page) must never replace it
    const shell = /\/(index\.html)?$/.test(url.pathname);
    e.respondWith(fetch(req).then((res) => { if (shell && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); } return res; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  // Built files have a content hash in their name, so a saved copy never goes stale
  // A built file must never be answered with a web page: right after a new version goes online the host can briefly
  // answer a not-yet-copied file with the app page (text/html). Keeping that copy would break the app for good.
  const isPage = (res) => (res.headers.get('content-type') || '').includes('text/html');
  e.respondWith(caches.match(req).then((hit) => {
    if (hit && !isPage(hit)) return hit;
    if (hit) caches.open(CACHE).then((c) => c.delete(req));
    return fetch(req).then((res) => {
      if (res.ok && !isPage(res) && (url.pathname.includes('/assets/') || url.pathname.includes('/icons/'))) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    });
  }));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: 'Video Library', body: e.data ? e.data.text() : '' }; }
  const title = typeof data.title === 'string' ? data.title.slice(0, 120) : 'Video Library';
  const body = typeof data.body === 'string' ? data.body.slice(0, 240) : '';
  const url = typeof data.url === 'string' && /^https?:\/\//.test(data.url) ? data.url : './#/inbox';
  e.waitUntil((async () => {
    await self.registration.showNotification(title, { body, tag: typeof data.tag === 'string' ? data.tag : undefined, icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { url } });
    // A count on the app icon where the phone supports it (Badging API)
    const shown = await self.registration.getNotifications();
    if (self.navigator && 'setAppBadge' in self.navigator) self.navigator.setAppBadge(shown.length).catch(() => {});
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url ?? './#/inbox', self.location.href);
  e.waitUntil((async () => {
    if (self.navigator && 'clearAppBadge' in self.navigator) self.navigator.clearAppBadge().catch(() => {});
    if (target.origin !== self.location.origin) return self.clients.openWindow(target.href);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.focus(); return win.navigate(target.href).catch(() => {}); }
    return self.clients.openWindow(target.href);
  })());
});
