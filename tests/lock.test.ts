import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import type { Env } from '../server/ctx.ts';
import { g } from './browser.ts';

process.env.HERMES_PWA_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-lock-'));
process.env.HERMES_PWA_ORIGIN = 'https://mac.example.ts.net:8447';
const { createAuth, newPairingCode } = await import('../server/auth.ts');
const { openStore } = await import('../server/db.ts');
const { HttpError } = await import('../server/cards.ts');
const SITE = 'https://mac.example.ts.net:8447'; const MIN = 60_000;

function setup(db = openStore(':memory:'), t = 1_800_000_000_000) {
  const auth = createAuth(db, () => {}, { now: () => t, login: 'sam@example.com' }); const app = new Hono<Env>();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e) }, 500)));
  auth.register(app); app.use('/api/*', auth.guard); auth.lock.register(app);
  app.get('/api/me', (c) => c.json({ lock: auth.lock.view(c.var.device.id) })); app.post('/api/push/arrived', (c) => c.json({ ok: true }));
  app.get('/api/live', () => new Response(new ReadableStream({ start(s) { s.enqueue(new TextEncoder().encode('data: hi\n\n')); } }), { headers: { 'content-type': 'text/event-stream' } }));
  const raw = (method: string, url: string, cookie?: string, json?: unknown, headers = {}) => app.request(SITE + url, { method, headers: { host: new URL(SITE).host, ...(method === 'GET' ? {} : { origin: SITE }), ...(cookie ? { cookie } : {}), 'content-type': 'application/json', ...headers }, body: json ? JSON.stringify(json) : undefined });
  const call = async (method: string, url: string, cookie?: string, json?: unknown, headers = {}) => { const r = await raw(method, url, cookie, json, headers); return { status: r.status, json: await r.json() as any, cookie: r.headers.get('set-cookie')?.split(';')[0] }; };
  const pair = async (cookie?: string) => (await call('POST', '/api/auth/pair', cookie, { code: newPairingCode(db, t) })).cookie!;
  const tap = (cookie?: string) => call('POST', '/api/auth/tailscale', cookie, { name: 'iPhone' }, { 'tailscale-user-login': 'sam@example.com' });
  return { db, call, raw, pair, tap, now: () => t, advance(ms: number) { t += ms; } };
}

test('there is no lock until one is set, and then only on that device', async () => {
  const x = setup(); const phone = await x.pair(); const mac = await x.pair();
  assert.deepEqual((await x.call('GET', '/api/me', phone)).json, { lock: null });
  assert.deepEqual((await x.call('POST', '/api/lock/now', phone)).json, { ok: true, lock: null }); assert.equal((await x.call('GET', '/api/me', phone)).status, 200); // nothing to lock with
  for (const pin of ['123', '12345', 'abcd', 1234, undefined]) assert.equal((await x.call('POST', '/api/lock/set', phone, { pin })).status, 400);
  assert.deepEqual((await x.call('POST', '/api/lock/set', phone, { pin: '4821' })).json, { ok: true, lock: { after: null } }); // locking by itself is off too
  assert.deepEqual((await x.call('GET', '/api/me', mac)).json, { lock: null });
  assert.ok(!JSON.stringify(x.db.prepare('SELECT * FROM locks').all()).includes('4821'));
});

test('while it is locked the computer gives that device nothing, and cuts what it was sending', async () => {
  const x = setup(); const phone = await x.pair(); const mac = await x.pair(); await x.call('POST', '/api/lock/set', phone, { pin: '4821' });
  const live = (await x.raw('GET', '/api/live', phone)).body!.getReader(); await live.read(); await x.call('POST', '/api/lock/now', phone); assert.equal((await live.read()).done, true);
  for (const [m, u] of [['GET', '/api/me'], ['GET', '/api/live'], ['GET', '/api/devices'], ['POST', '/api/auth/signout'], ['POST', '/api/lock/off'], ['POST', '/api/lock/set'], ['POST', '/api/lock/after'], ['GET', '/api/lock/open']]) { const r = await x.call(m, u, phone, m === 'POST' ? { pin: '4821', was: '4821', after: 5 } : undefined); assert.equal(r.status, 423, u); assert.equal(r.json.code, 'locked'); }
  assert.equal((await x.call('POST', '/api/push/arrived', phone)).status, 200); assert.equal((await x.call('GET', '/api/me', mac)).status, 200);
  assert.deepEqual((await x.call('POST', '/api/lock/open', phone, { pin: '4821' })).json, { ok: true, lock: { after: null } }); assert.equal((await x.call('GET', '/api/me', phone)).status, 200);
});

test('five wrong tries cost a wait that grows, also after a restart and on another device', async () => {
  const x = setup(); const phone = await x.pair(); const mac = await x.pair(); for (const d of [phone, mac]) await x.call('POST', '/api/lock/set', d, { pin: '4821' }); await x.call('POST', '/api/lock/now', phone);
  const tried = async (pin: unknown, d = phone, at = x) => (await at.call('POST', '/api/lock/open', d, { pin })).json;
  for (const left of [4, 3, 2, 1]) assert.deepEqual(await tried('0000'), { ok: false, left });
  assert.deepEqual(await tried(null), { ok: false, wait: 60 });
  assert.deepEqual(await tried('4821'), { ok: false, wait: 60 }); // not even the right one
  assert.deepEqual((await x.call('POST', '/api/lock/off', mac, { pin: '4821' })).json, { ok: false, wait: 60 });
  assert.deepEqual(await tried('4821', phone, setup(x.db, x.now())), { ok: false, wait: 60 });
  x.advance(MIN); assert.deepEqual(await tried('0000'), { ok: false, wait: 300 }); x.advance(5 * MIN); assert.deepEqual(await tried('0000'), { ok: false, wait: 900 }); x.advance(15 * MIN); assert.deepEqual(await tried('0000'), { ok: false, wait: 900 });
  x.advance(15 * MIN); assert.equal((await tried('4821')).ok, true); await x.call('POST', '/api/lock/now', phone); assert.deepEqual(await tried('0000'), { ok: false, left: 4 });
});

test('changing it or taking it off needs the one there is, and the time stays', async () => {
  const x = setup(); const d = await x.pair(); await x.call('POST', '/api/lock/set', d, { pin: '4821' });
  assert.equal((await x.call('POST', '/api/lock/after', d, { after: 7 })).status, 400); assert.deepEqual((await x.call('POST', '/api/lock/after', d, { after: 0 })).json.lock, { after: 0 });
  assert.equal((await x.call('POST', '/api/lock/set', d, { pin: '1111' })).json.ok, false); assert.equal((await x.call('POST', '/api/lock/set', d, { pin: '1111', was: '9999' })).json.ok, false);
  assert.deepEqual((await x.call('POST', '/api/lock/set', d, { pin: '1111', was: '4821' })).json, { ok: true, lock: { after: 0 } });
  assert.equal((await x.call('POST', '/api/lock/off', d, { pin: '4821' })).json.ok, false); assert.deepEqual((await x.call('POST', '/api/lock/off', d, { pin: '1111' })).json, { ok: true, lock: null });
});

test('a code from Hermes takes off a forgotten PIN, and keeps the device; a wrong code does not', async () => {
  const x = setup(); const d = await x.pair(); await x.call('POST', '/api/lock/set', d, { pin: '4821' }); await x.pair(d); assert.ok((await x.call('GET', '/api/me', d)).json.lock); // open: the code has nothing to do with it
  await x.call('POST', '/api/lock/now', d); for (let i = 0; i < 5; i++) await x.call('POST', '/api/lock/open', d, { pin: '0000' });
  assert.equal((await x.call('POST', '/api/auth/pair', d, { code: 'AAAAAAAA' })).status, 400); assert.equal((await x.call('GET', '/api/me', d)).status, 423);
  await x.pair(d); assert.deepEqual((await x.call('GET', '/api/me', d)).json, { lock: null }); assert.equal((await x.call('GET', '/api/devices', d)).json.length, 1);
  assert.equal((await x.call('POST', '/api/lock/set', d, { pin: '1111' })).json.ok, true); assert.deepEqual((await x.call('POST', '/api/lock/open', d, { pin: '0000' })).json, { ok: false, left: 4 }); // and the count starts again
});

test('a device that is signed out leaves no PIN behind', async () => {
  const x = setup(); const d = await x.pair(); await x.call('POST', '/api/lock/set', d, { pin: '4821' }); await x.call('POST', '/api/auth/signout', d); assert.equal(x.db.prepare('SELECT * FROM locks').all().length, 0);
});

test('one tap with Tailscale is no way round the PIN, not in another browser and not once the data of the app is gone', async () => {
  const x = setup(); const d = (await x.tap()).cookie!; assert.deepEqual((await x.call('GET', '/api/me', d)).json, { lock: null }); // nobody has one: nothing to ask for
  await x.call('POST', '/api/lock/set', d, { pin: '4821' }); await x.call('POST', '/api/lock/after', d, { after: 1 }); await x.call('POST', '/api/lock/now', d);
  assert.equal((await x.tap(d)).status, 200); assert.equal((await x.call('GET', '/api/me', d)).status, 423);
  const other = (await x.tap()).cookie!; assert.equal((await x.call('GET', '/api/me', other)).status, 423); assert.equal((await x.call('POST', '/api/lock/open', other, { pin: '0000' })).json.ok, false);
  assert.deepEqual((await x.call('POST', '/api/lock/open', other, { pin: '4821' })).json, { ok: true, lock: { after: 1 } }); assert.equal((await x.call('GET', '/api/me', other)).status, 200);
  assert.deepEqual((await x.call('POST', '/api/lock/off', other, { pin: '4821' })).json, { ok: true, lock: null }); assert.equal((await x.call('GET', '/api/me', d)).status, 423); // it is this device's own from there
  const coded = await x.pair(); assert.deepEqual((await x.call('GET', '/api/me', coded)).json, { lock: null }); // a code is proof enough
  await x.call('POST', '/api/lock/open', d, { pin: '4821' }); await x.call('POST', '/api/auth/signout', d); assert.deepEqual((await x.call('GET', '/api/me', (await x.tap()).cookie!)).json, { lock: null }); // signed out by whoever knew it
});

// ---- on the device ----
const bag = new Map<string, string>(); g.sessionStorage = { getItem: (k: string) => bag.get(k) ?? null, setItem: (k: string, v: string) => bag.set(k, v), removeItem: (k: string) => bag.delete(k) };
const root = new Set<string>(); g.document.documentElement.toggleAttribute = (k: string, on: boolean) => { on ? root.add(k) : root.delete(k); };
const heard: Record<string, (e?: any) => void> = {}; g.document.addEventListener = (k: string, f: () => void) => { heard[k] = f; }; g.addEventListener = (k: string, f: () => void) => { heard[k] = f; };
const asked: string[] = []; let answer: (p: string) => [number, unknown] = () => [200, { ok: true }]; g.fetch = async (p: string) => { asked.push(p); const [s, b] = answer(p); return new Response(JSON.stringify(b), { status: s }); };
const L = await import('../src/lib/lock.ts'); const { api } = await import('../src/lib/api.ts'); const { talking } = await import('../src/lib/voice.ts');
const away = (s: 'hidden' | 'visible') => { g.document.visibilityState = s; heard.visibilitychange(); }; const real = Date.now; let skew = 0; Date.now = () => real() + skew; const open = (after: number | null) => { skew = 0; g.document.visibilityState = 'visible'; L.pinGone(); L.followLock({ after }); };

test('whether it asks as the page starts', () => {
  const now = 10 * 60 * MIN; const w = { opened: false, seen: now - 1000, here: 0, app: true, now }; const k = { after: null, shut: false };
  assert.equal(L.asks(null, w), false); assert.equal(L.asks(k, w), true); // opened anew
  assert.equal(L.asks(k, { ...w, opened: true }), false); // only the page started again, for an update
  assert.equal(L.asks({ ...k, shut: true }, { ...w, opened: true }), true); // it was locked, and starting again is no way round it
  assert.equal(L.asks({ ...k, after: 5 }, { ...w, opened: true, seen: now - 5 * MIN }), true);
  assert.equal(L.asks(k, { ...w, app: false, here: now - 1000 }), false); assert.equal(L.asks(k, { ...w, here: now - 1000 }), true); // a second tab in a browser, but not the app on a phone
});

test('it locks after the time they chose and not before, and never by itself when that is off', () => {
  open(5); skew = 4 * MIN; away('hidden'); assert.ok(root.has('data-away')); away('visible'); assert.ok(!root.has('data-away')); assert.equal(L.isShut(), false); skew = 5.1 * MIN; heard.pointerdown(); assert.equal(L.isShut(), true); assert.ok(root.has('data-shut')); assert.equal(JSON.parse(g.localStorage.getItem('pin')).shut, true);
  open(5); skew = 4 * MIN; heard.pointerdown(); skew = 8 * MIN; heard.pointerdown(); assert.equal(L.isShut(), false); // in use
  open(0); skew = MIN; heard.pointerdown(); assert.equal(L.isShut(), false); away('hidden'); assert.equal(L.isShut(), true);
  open(null); skew = 900 * MIN; away('hidden'); away('visible'); heard.pointerdown(); assert.equal(L.isShut(), false); L.lockNow(); assert.equal(L.isShut(), true);
  open(0); talking.topic = 'dm'; away('hidden'); assert.equal(L.isShut(), false); talking.topic = ''; // not in the middle of a call
  L.followLock(null); L.lockNow(); assert.equal(L.isShut(), false); skew = 0;
});

test('what is asked for while it is locked waits, and goes on once it is open', async () => {
  open(null); L.lockNow(); asked.length = 0; answer = (p) => (p === '/api/lock/open' ? [200, { ok: true, lock: { after: 5 } }] : [200, { hi: 1 }]); let got: unknown; const p = api('/api/topics').then((r) => { got = r; });
  await new Promise((r) => setTimeout(r, 20)); assert.equal(got, undefined); assert.deepEqual(asked, []);
  assert.equal(await L.tryPin('4821'), null); await p; assert.deepEqual(got, { hi: 1 }); assert.deepEqual(asked, ['/api/lock/open', '/api/topics']); assert.deepEqual(L.useLock.getState(), { lock: { after: 5 }, shut: false });
});

test('the computer says it is locked: the page locks too, and a wrong PIN leaves it so', async () => {
  open(null); let first = true; answer = (p) => (p === '/api/lock/open' ? [200, { ok: false, left: 4 }] : first ? ((first = false), [423, { code: 'locked' }]) : [200, { hi: 2 }]); const p = api('/api/topics');
  await new Promise((r) => setTimeout(r, 20)); assert.equal(L.isShut(), true); assert.deepEqual(await L.tryPin('0000'), { ok: false, left: 4 }); assert.equal(L.isShut(), true); L.pinGone(); assert.deepEqual(await p, { hi: 2 });
});

test('locked or opened in one tab, it is so in the others', () => {
  open(5); g.localStorage.setItem('pin', '{"after":5,"shut":true}'); heard.storage({ key: 'pin' }); assert.equal(L.isShut(), true); g.localStorage.setItem('pin', '{"after":5,"shut":false}'); heard.storage({ key: 'pin' }); assert.equal(L.isShut(), false);
  L.forgetLock(); assert.equal(g.localStorage.getItem('pin'), null);
});
