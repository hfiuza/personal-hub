// Keeps the app opening offline and shows task reminders. Your data is kept by the app itself, not here.
const CACHE = 'hub-6', SHELL = ['/', '/app.css', '/app.js', '/store.js', '/core.js', '/md.js', '/pages.js', '/side.js', '/map.js', '/notion.js', '/manifest.webmanifest', '/icon-192.png', '/font.woff2', '/font-ext.woff2', '/font-italic.woff2', '/font-title.woff2'];
addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), key = e.request.mode === 'navigate' ? '/' : u.pathname;
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|auth|mcp|authorize|oauth|hooks|\.well-known)/.test(u.pathname) || !SHELL.includes(key)) return;
  // Newest version when online, the saved one when not (or when the network is too slow).
  e.respondWith((async () => {
    const c = await caches.open(CACHE), saved = await c.match(key);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    net.catch(() => {});
    if (!saved) return net;
    return Promise.race([net.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 2500))]);
  })());
});
addEventListener('push', e => e.waitUntil((async () => {
  let list = []; try { const r = await fetch('/api/push/due'); if (r.ok) list = await r.json(); } catch {}
  if (!list.length) return registration.showNotification('Hub', { body: 'You have a reminder', icon: '/icon-192.png', tag: 'hub' });
  await Promise.all(list.map(t => registration.showNotification(t.title, { body: `${t.due_time} · ${t.project}`, icon: '/icon-192.png', tag: t.id + t.due_time, data: t.id })));
})()));
addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => {
  const w = (await clients.matchAll({ type: 'window' }))[0], url = e.notification.data ? '/#task-' + e.notification.data : '/';
  if (w) { await w.focus(); w.postMessage({ open: e.notification.data }); } else await clients.openWindow(url);
})()); });
