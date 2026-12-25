import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

/** public/sw.js on a make-believe phone. `net` is the computer: what each path answers, or nothing when it is out of reach. */
function phone(net: Record<string, string>, stores: Record<string, Record<string, string>> = {}) {
  const O = 'https://mac.test'; const path = (u: any) => new URL(typeof u === 'string' ? u : u.url, O).pathname; const on: Record<string, (e: any) => void> = {};
  const answer = (at: string, text: string) => new Response(text, { headers: { 'content-type': text.startsWith('<') ? 'text/html; charset=UTF-8' : 'text/javascript' } });
  const fetch = async (u: any) => { const at = path(u); if (net[at] === undefined) throw new TypeError('network'); return net[at] === '404' ? new Response(null, { status: 404 }) : answer(at, net[at]); };
  const shelf = (n: string) => { const m = (stores[n] ??= {}); return { match: async (u: any) => (m[path(u)] === undefined ? undefined : answer(path(u), m[path(u)])), put: async (u: any, r: Response) => { m[path(u)] = await r.text(); }, addAll: async (us: string[]) => { for (const u of us) m[u] = await (await fetch(u)).text(); } }; };
  const caches = { open: async (n: string) => shelf(n), keys: async () => Object.keys(stores), has: async (n: string) => n in stores, delete: async (n: string) => delete stores[n], match: async (u: any) => { for (const n of Object.keys(stores)) { const r = await shelf(n).match(u); if (r) return r; } } };
  const self = { addEventListener: (n: string, f: (e: any) => void) => { on[n] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} }, registration: {} };
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, caches, fetch, URL, Response, AbortSignal, location: { origin: O }, console });
  const fire = async (name: string, e: any = {}) => { const wait: Promise<unknown>[] = []; let said: Promise<Response> | undefined; on[name]({ ...e, waitUntil: (p: Promise<unknown>) => wait.push(p), respondWith: (p: Promise<Response>) => { said = p; } }); const out = said && (await said.then((r) => r.text(), (x) => `failed: ${x.message}`)); await Promise.all(wait); return out; };
  return { stores, fire, open: () => fire('fetch', { request: { url: `${O}/t/dm`, method: 'GET', mode: 'navigate' } }), get: (at: string) => fire('fetch', { request: { url: O + at, method: 'GET', mode: 'cors' } }) };
}
const html = (n: string) => `<!doctype html><script src="/assets/${n}.js"></script>`; const rest = { '/manifest.webmanifest': '{}', '/theme.js': 'theme', '/icons/icon-192.png': 'png' };

test('the app opens from the phone, and the newer one behind it is there the next time', async () => {
  const net: Record<string, string> = { ...rest, '/': html('one'), '/assets/one.js': 'ONE' }; const p = phone(net); await p.fire('install'); await p.fire('activate'); assert.equal(await p.open(), html('one'));
  net['/'] = html('two'); net['/assets/two.js'] = 'TWO'; delete net['/assets/one.js']; assert.equal(await p.open(), html('one')); assert.equal(await p.get('/assets/one.js'), 'ONE'); assert.equal(await p.open(), html('two')); assert.equal(await p.get('/assets/two.js'), 'TWO');
  for (const k of Object.keys(net)) delete net[k]; assert.equal(await p.open(), html('two'), 'and with the computer out of reach');
});

test('a build that is only half there is not kept, whether its script is missing or answered with the page', async () => {
  for (const half of ['404', html('two')]) {
    const net: Record<string, string> = { ...rest, '/': html('one'), '/assets/one.js': 'ONE' }; const p = phone(net); await p.fire('install'); net['/'] = html('two'); net['/assets/two.js'] = half;
    await p.open(); assert.equal(await p.open(), html('one')); assert.equal(p.stores['shell-v5']['/assets/two.js'], undefined); await p.get('/assets/two.js'); assert.equal(p.stores['shell-v5']['/assets/two.js'], undefined);
    net['/assets/two.js'] = 'TWO'; await p.open(); assert.equal(await p.open(), html('two'));
  }
});

test('a poor line while updating keeps the copy they have, and never turns a page that did arrive into an error', async () => {
  const net: Record<string, string> = { ...rest, '/': html('two') }; const p = phone(net, { 'shell-v3': { '/': html('one'), '/assets/one.js': 'ONE' }, 'chats-v1': { '/start': '{}' } });
  await p.fire('install'); await p.fire('activate'); assert.ok(p.stores['shell-v3']); assert.equal(await p.open(), html('one'));
  net['/assets/two.js'] = 'TWO'; await p.open(); assert.deepEqual(Object.keys(p.stores).sort(), ['chats-v1', 'shell-v5'], 'the old copy goes, the chats stay'); assert.equal(await p.open(), html('two'));
  assert.equal(await phone({ '/': html('two') }).open(), html('two'), 'nothing kept and the script out of reach');
});

test('a new build takes over by itself once, and never over something they would lose', async () => {
  const kept = new Map<string, string>(); const session = new Map<string, string>(); let reloads = 0; let open: unknown = null;
  const define = (o: Record<string, unknown>) => { for (const [k, value] of Object.entries(o)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); };
  define({ localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => session.set(k, v) }, location: { pathname: '/t/dm', reload: () => { reloads++; } }, document: { querySelectorAll: () => [], querySelector: () => open, activeElement: null }, performance: { now: () => 900 },
    caches: { keys: async () => ['shell-v5', 'chats-v1'], open: async () => ({ match: async (u: string) => kept.get(u), put: async (u: string, r: Response) => { kept.set(u, await r.text()); } }) }, fetch: async (u: string) => new Response(u === '/' ? html('two') : 'TWO', { headers: { 'content-type': u === '/' ? 'text/html' : 'text/javascript' } }) });
  const { hold, moveTo } = await import('../src/lib/shell.ts'); const { edit } = await import('../src/lib/draft.ts');
  const free = hold(); assert.equal(await moveTo('b1'), false, 'while recording'); free(); free(); edit('dm', { atts: [{ id: 'a', name: 'a.pdf' }] }); assert.equal(await moveTo('b1'), false, 'with a file waiting'); edit('dm', { atts: [] }); open = {}; assert.equal(await moveTo('b1'), false, 'with something open'); open = null;
  assert.equal(reloads, 0); assert.equal(await moveTo('b1'), true); assert.equal(await moveTo('b1'), false, 'only once'); assert.equal(reloads, 1); assert.deepEqual([...kept.keys()], ['/assets/two.js', '/']);
});
