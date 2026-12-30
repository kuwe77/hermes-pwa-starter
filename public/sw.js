/* Push, badge and the app's own files, so it opens without waiting for the computer. Recent chats are kept in CHATS, which only the app creates (when signed in) and deletes (on sign out). */
const SHELL = 'shell-v5', CHATS = 'chats-v1';
/** The newest page goes in only together with the files it asks for, so what is kept always works by itself. Older copies of the app go once this one is whole. */
async function keep(r) {
  if (!r.ok || r.redirected) return;
  const c = await caches.open(SHELL); const html = await r.clone().text();
  await Promise.all([...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g))].map(async (u) => {
    if (await c.match(u)) return;
    const a = await fetch(u); if (!a.ok || a.headers.get('content-type')?.includes('text/html')) throw new Error(u);
    await c.put(u, a);
  }));
  await c.put('/', r); await tidy();
}
async function tidy() { if (await (await caches.open(SHELL)).match('/')) await Promise.all((await caches.keys()).filter((k) => k !== SHELL && k !== CHATS).map((k) => caches.delete(k))); }
const page = () => fetch('/', { cache: 'no-store' });
const kept = async (at) => (await (await caches.open(SHELL)).match(at)) || caches.match(at);
self.addEventListener('install', (e) => { e.waitUntil(Promise.all([page().then(keep), caches.open(SHELL).then((c) => c.addAll(['/manifest.webmanifest', '/theme.js', '/icons/icon-192.png']))]).catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(tidy().then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/hooks/') || u.pathname.startsWith('/share')) return;
  // Opens from the phone at once and looks for a newer one behind it. The app says when there is one (src/lib/shell.ts).
  if (e.request.mode === 'navigate') {
    if (/\.\w+$/.test(u.pathname)) return;
    // With nothing kept they get the page as it comes; keeping it must never stand in the way of showing it.
    const next = page(); e.waitUntil(next.then((r) => keep(r.clone())).catch(() => {}));
    e.respondWith(kept('/').then((hit) => hit || next));
  } else if (u.pathname === '/theme.js') {
    const next = fetch(e.request).then(async (r) => { if (r.ok) await (await caches.open(SHELL)).put('/theme.js', r.clone()); return r; }); e.waitUntil(next.catch(() => {}));
    e.respondWith(kept('/theme.js').then((hit) => hit || next));
  } else if (u.pathname.startsWith('/assets/') || u.pathname.startsWith('/icons/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok && !r.headers.get('content-type')?.includes('text/html')) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, copy)); } return r; })));
  }
});
/** Brings the chat an alert is about onto the phone, so it is there when they tap. Never in the way of the alert itself. */
async function fetchAhead(url) {
  try {
    const id = /^\/t\/([^/]+)$/.exec(new URL(url, location.origin).pathname)?.[1];
    if (!id || !(await caches.has(CHATS))) return;
    const at = `/api/topics/${id}/timeline`; const r = await fetch(at, { signal: AbortSignal.timeout(10000) });
    if (r.ok && (await caches.has(CHATS))) await (await caches.open(CHATS)).put(at, r);
  } catch { /* the computer is out of reach */ }
}
/** iOS stacks alerts with the same tag instead of replacing them, so the earlier ones are closed by hand. */
async function closeOld(tag) {
  if (!tag) return;
  const all = await self.registration.getNotifications().catch(() => []);
  for (const n of all) if (n.tag === tag || (tag === 'cards' && String(n.tag).startsWith('card:'))) n.close();
}
/** Tells the computer an alert really got here, and which ones are on display. Kept short, and it can never stop an alert from showing. */
async function arrived(tag) {
  try {
    const on = await self.registration.getNotifications();
    await fetch('/api/push/arrived', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tag, showing: on.map((n) => n.tag).slice(0, 20) }), signal: AbortSignal.timeout(1500) });
  } catch { /* the computer is out of reach */ }
}
/** Safari shows its alert only when this is finished, so a slow connection must not hold it up: until it shows, the next one cannot replace it and both are there. */
const atMost = (ms, p) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms))]);
self.addEventListener('push', (e) => {
  // Safari hands over the alert it is about to show by itself. Leaving it alone keeps Safari's own way of opening it.
  if (e.notification) { e.waitUntil(closeOld(e.notification.tag).catch(() => {}).then(() => atMost(1500, Promise.all([arrived(e.notification.tag), fetchAhead(e.notification.navigate || e.notification.data?.url || '/')])))); return; }
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const n = d.notification || d;
  const url = d.url || n.navigate || '/';
  const badge = Number(d.badge ?? n.app_badge);
  e.waitUntil((async () => {
    if (Number.isFinite(badge) && self.navigator.setAppBadge) await (badge > 0 ? self.navigator.setAppBadge(badge) : self.navigator.clearAppBadge()).catch(() => {});
    await closeOld(d.tag || n.tag).catch(() => {});
    await self.registration.showNotification(n.title || 'Hermes', { body: n.body || 'Open to see it', tag: d.tag || n.tag, renotify: !!(d.tag || n.tag), requireInteraction: !!d.urgent, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url } });
    await arrived(d.tag || n.tag); await fetchAhead(url);
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const to = new URL(e.notification.data?.url || '/', location.origin);
  const url = to.origin === location.origin ? to.href : location.origin;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find((x) => 'focus' in x);
    if (c) { await c.focus(); c.postMessage({ type: 'open', url: to.pathname + to.search }); } else await self.clients.openWindow(url);
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
