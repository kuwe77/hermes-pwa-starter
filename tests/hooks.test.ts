import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { Ctx, Env } from '../server/ctx.ts';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-hooks-'));
const home = process.env.HERMES_HOME = path.join(root, 'hermes');
process.env.HERMES_PWA_DATA = path.join(root, 'data');
after(() => clear(root));

const { openStore } = await import('../server/db.ts');
const { createBus } = await import('../server/bus.ts');
const { createSettings } = await import('../server/settings.ts');
const { createCards, HttpError } = await import('../server/cards.ts');
const { readSecrets, register, registerIngest, samplePayload, secretsFile, sign, signedRequest, SIG_HEADER, SOURCES, TS_HEADER } = await import('../server/hooks.ts');

// A second sender, the way someone would add one: it quotes strangers, so its text is tamed.
SOURCES.shop = { name: 'Shop', topicId: null, how: 'Shop webhook', adapt: (p) => (p?.order ? { key: String(p.order), type: 'payment.paid', title: 'Payment received: USD 10', body: String(p.note ?? ''), severity: 'good' } : null), sample: (id) => ({ order: id, note: 'A sample' }) };

function world() {
  const db = openStore(':memory:'); const bus = createBus(); const settings = createSettings(db, bus);
  const events: any[] = [], alerts: any[] = [];
  bus.on((e) => { if (e.type === 'event') events.push(e.event); });
  const cards = createCards(db, bus, { opened() {}, settled() {} });
  const ctx = { db, bus, settings, cards, audit() {}, push: { notify: async (n: any) => { alerts.push(n); return 1; }, vapidKey: () => '' }, topics: { get: () => null } } as unknown as Ctx;
  const app = new Hono<Env>();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e) }, 500)));
  registerIngest(app, () => ctx);
  return { db, ctx, cards, app, events, alerts, settings };
}
const send = async (app: Hono<Env>, source: string, payload: unknown, edit: (i: any) => void = () => {}) => { const i: any = signedRequest(payload, readSecrets()[source]); edit(i); const r = await app.request(`/hooks/${source}`, i); return { status: r.status, body: (await r.json()) as any }; };

test('keys are private, one per source, and survive a restart', () => {
  world(); const a = readSecrets();
  if (process.platform !== 'win32') assert.equal(fs.statSync(secretsFile()).mode & 0o777, 0o600);
  assert.deepEqual(Object.keys(a).sort(), Object.keys(SOURCES).sort());
  assert.equal(new Set(Object.values(a)).size, Object.keys(SOURCES).length);
  world(); assert.deepEqual(readSecrets(), a);
});
test('only a fresh, correct signature for that source gets in', async () => {
  const w = world(); const p = { id: '1', title: 'Hi' };
  assert.equal((await send(w.app, 'generic', p)).status, 200);
  assert.equal((await send(w.app, 'generic', p, (i) => { i.body += ' '; })).status, 401);
  assert.equal((await send(w.app, 'generic', p, (i) => { delete i.headers[SIG_HEADER]; })).status, 401);
  assert.equal((await send(w.app, 'generic', p, (i) => { i.headers[SIG_HEADER] = sign(readSecrets().shop, i.headers[TS_HEADER], i.body); })).status, 401);
  for (const shift of [-301, 301]) assert.equal((await send(w.app, 'generic', p, (i) => { const ts = String(Math.floor(Date.now() / 1000) + shift); i.headers[TS_HEADER] = ts; i.headers[SIG_HEADER] = sign(readSecrets().generic, ts, i.body); })).status, 401);
  for (const bad of ['nope', 'constructor', '__proto__']) assert.equal((await w.app.request(`/hooks/${bad}`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(w.app, 'generic', { id: '2', title: 'x', body: 'y'.repeat(300_000) })).status, 413);
  assert.equal((w.db.prepare('SELECT count(*) n FROM events').get() as any).n, 1);
});
test('a repeat is stored and announced once', async () => {
  const w = world(); const p = { id: 'same', title: 'Backup done', severity: 'good' };
  assert.equal((await send(w.app, 'generic', p)).body.duplicate, false);
  assert.equal((await send(w.app, 'generic', p)).body.duplicate, true);
  assert.equal(w.events.length, 1); assert.equal(w.alerts.length, 1);
  assert.equal(w.alerts[0].title, 'Backup done'); assert.ok(!/Backup/.test(w.alerts[0].privateBody), 'the hidden wording gives nothing away');
});
test('too many in a minute are turned away', async () => {
  const w = world(); let last = 200;
  for (let i = 0; i < 121; i++) last = (await send(w.app, 'generic', { id: `r${i}`, title: 'x' })).status;
  assert.equal(last, 429);
  assert.equal((await send(w.app, 'shop', samplePayload('shop'))).status, 200);
});
test('a flood of forged posts cannot shut out a real sender', async () => {
  const w = world(); let last = 0;
  for (let i = 0; i < 1300; i++) last = (await send(w.app, 'generic', { id: 'x', title: 'x' }, (r) => { r.headers[SIG_HEADER] = 'a'.repeat(64); })).status;
  assert.equal(last, 429);
  assert.equal((await send(w.app, 'shop', samplePayload('shop'))).status, 200);
});
test('a test says whether real ones can arrive', async () => {
  const w = world(); register(w.app, w.ctx);
  const tried = async (s: string) => (await (await w.app.request(`/api/hooks/${s}/test`, { method: 'POST' })).json()) as any;
  const r = await tried('shop'); assert.equal(r.connected, false); assert.match(r.note, /not connected yet/); assert.match(r.event.body, /not connected yet/);
  assert.equal((await tried('generic')).connected, true);
  await send(w.app, 'shop', { order: 'r1' }); assert.equal((await tried('shop')).connected, true);
});
test('a stranger cannot add layout, links or a hidden rest to an event', async () => {
  const w = world(); const text = '# Paid\n- [Pay](https://evil.example) **ok** <details><summary>x</summary> <!-- `a`';
  await send(w.app, 'shop', { order: 'm', note: text });
  assert.doesNotMatch(w.events[0].body, /[<>[\]*`]|^#/m); assert.match(w.events[0].body, /Pay/);
  await send(w.app, 'generic', { id: 'g', title: 't', body: '**mine** <!-- x' }); assert.match(w.events[1].body, /\*\*mine\*\* <\u2060!--/);
});
test('info stays quiet, and the setting is respected', async () => {
  const w = world();
  await send(w.app, 'generic', { id: 'i', title: 'fyi', severity: 'info' }); assert.equal(w.alerts.length, 0);
  w.settings.set({ notifyEvents: false }); await send(w.app, 'generic', { id: 'b', title: 'bad', severity: 'bad' }); assert.equal(w.alerts.length, 0);
});

test('every sample goes through the real path and is marked as a test', async () => {
  const w = world(); register(w.app, w.ctx);
  for (const s of Object.keys(SOURCES)) {
    const r = await w.app.request(`/api/hooks/${s}/test`, { method: 'POST' }); const { event } = (await r.json()) as any;
    assert.equal(r.status, 200, s); assert.equal(event.test, true); assert.match(event.title, /^Test: /); assert.equal(event.source, s);
  }
  const list = (await (await w.app.request('/api/hooks')).json()) as any[];
  assert.ok(list.every((h) => h.count7d === 0 && h.lastAt === null), 'tests do not count as real traffic');
  const text = JSON.stringify(list); for (const k of Object.values(readSecrets())) assert.ok(!text.includes(k));
});
