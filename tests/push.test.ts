import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import type { Card, Device, Settings, Topic } from '../shared/types.ts';
import type { Env } from '../server/ctx.ts';
import type { SendOptions, Subscription } from '../server/push.ts';

process.env.HERMES_PWA_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-push-'));
process.env.HERMES_PWA_ORIGIN = 'https://mac.example.ts.net:8447';
const { createPush } = await import('../server/push.ts');
const { openStore } = await import('../server/db.ts');
const { createBus } = await import('../server/bus.ts');
const { createCards, HttpError } = await import('../server/cards.ts');
const { DEFAULTS } = await import('../server/settings.ts');

const MIN = 60_000, HOUR = 60 * MIN;
/** Noon local time, so quiet hours can be set around it in any zone. */
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime();
const keyPair = () => { const e = createECDH('prime256v1'); e.generateKeys(); return { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') }; };

/** cards.ts reads Date.now(), so the fake clock covers both. */
function setup(t: { mock: { method: typeof import('node:test').mock.method } }, over: Partial<Settings> = {}, start = NOON) {
  let time = start; t.mock.method(Date, 'now', () => time);
  const db = openStore(':memory:'); const bus = createBus();
  let settings: Settings = { ...DEFAULTS, previews: false, ...over };
  const sent: { at: number; endpoint: string; data: any; opts: SendOptions }[] = [];
  let answer: (n: number) => number = () => 201; let calls = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const send = async (sub: Subscription, data: string, opts: SendOptions) => { const code = answer(++calls); if (code !== 201) throw Object.assign(new Error('no'), code ? { statusCode: code, body: '{"reason":"BadJwtToken"}' } : {}); sent.push({ at: time, endpoint: sub.endpoint, data: JSON.parse(data), opts }); };
  const make = () => {
    const push = createPush(db, bus, { get: () => settings, set: (p) => (settings = { ...settings, ...p }) }, { send, now: () => time, later: (fn, ms) => { timers.push({ at: time + ms, fn }); }, keys: { publicKey: 'pub', privateKey: 'priv' } });
    const cards = createCards(db, bus, { opened: (c) => push.opened(c), settled: (c) => push.settled(c) });
    push.bindCards(cards);
    return { push, cards };
  };
  let live = make();
  const device = (id: string) => { db.prepare('INSERT OR IGNORE INTO devices(id,name,token_hash,created_at,last_seen_at) VALUES(?,?,?,0,0)').run(id, id, id); db.prepare('INSERT INTO push_subs(id,device_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,0)').run(`s-${id}`, id, `https://web.push.apple.com/${id}`, 'p', 'a'); };
  device('phone');
  bus.emit({ type: 'topics', topics: [{ id: 't:1', name: 'Website' }, { id: 't:2', name: 'Meta Ads' }] as Topic[] });
  const settle = () => new Promise((f) => setImmediate(f));
  const x = {
    db, bus, sent, device, settle,
    get push() { return live.push; }, get cards() { return live.cards; },
    restart() { timers.length = 0; live = make(); },
    answer(fn: (n: number) => number) { answer = fn; },
    set(p: Partial<Settings>) { settings = { ...settings, ...p }; },
    /** Moves the clock in the scheduler's own five-second steps. */
    async run(ms: number) {
      const end = time + ms;
      while (time < end) {
        time = Math.min(end, time + 5000);
        for (const d of timers.filter((d) => d.at <= time)) { timers.splice(timers.indexOf(d), 1); d.fn(); await settle(); }
        await live.push.tick();
      }
    },
    minutes: () => sent.map((s) => Math.round((s.at - start) / MIN)),
    card: (id: string, p: Partial<Card> = {}): Card => ({ id, source: 'question', topicId: 't:1', title: `Title ${id}`, body: 'Body with **names**', media: [], actions: [{ id: 'a', label: 'A', style: 'primary', kind: 'press' }], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: time, updatedAt: time, ...p }),
    prefs: (id: string, muted: number, read = 0) => db.prepare('INSERT OR REPLACE INTO topic_prefs(topic_id,muted,read_at) VALUES(?,?,?)').run(id, muted, read),
  };
  return x;
}

test('an unanswered card alerts at once, climbs the ladder, then repeats hourly until settled', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('q1'));
  await x.run(4 * HOUR);
  assert.deepEqual(x.minutes().slice(0, 8), [0, 1, 3, 10, 30, 60, 120, 180]);
  const n = x.sent.length;
  x.cards.settle('q1', 'done', 'Yes');
  await x.run(5 * HOUR);
  assert.equal(x.sent.length, n);
});

test('the payload works declaratively and in the service worker', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('q/1'));
  await x.run(5000);
  const { data, opts } = x.sent[0];
  assert.equal(data.web_push, 8030); assert.equal(data.app_badge, 1); assert.equal(data.badge, 1);
  assert.deepEqual(data.notification, { title: 'Website', body: 'Hermes has a question', navigate: 'https://mac.example.ts.net:8447/t/t%3A1?card=q%2F1', silent: false, app_badge: '1', mutable: true, tag: 'card:q/1' }); assert.equal(data.mutable, true);
  assert.equal(data.url, '/t/t%3A1?card=q%2F1'); assert.equal(data.title, 'Website'); assert.equal(data.tag, 'card:q/1');
  assert.equal(opts.urgency, 'high'); assert.ok(opts.ttl > 0); assert.match(opts.topic, /^[\w-]{32}$/);
});

test('previews off never leaks the title or body; previews on shows them', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('q1', { title: 'Invoice for Siti' }));
  await x.run(5000);
  await x.push.notify({ title: 'Payment from Siti', body: 'RM 900', url: '/events', tag: 'e' });
  await x.push.notify({ title: 'Website: Hermes replied', body: 'Siti said yes', privateBody: 'Tap to read it', url: '/t/t%3A1', tag: 'r' });
  assert.doesNotMatch(JSON.stringify(x.sent.map((s) => s.data)), /Siti|RM 900/);
  assert.equal(x.sent[1].data.title, 'Hermes'); assert.equal(x.sent[2].data.title, 'Website'); assert.equal(x.sent[2].data.body, 'Tap to read it');
  x.set({ previews: true });
  await x.run(MIN);
  assert.equal(x.sent[3].data.body, 'Still waiting: Invoice for Siti. Body with names');
});

test('a restart resumes the ladder where it was', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('q1'));
  await x.run(2 * MIN);
  assert.deepEqual(x.minutes(), [0, 1]);
  x.restart();
  await x.run(2 * MIN);
  assert.deepEqual(x.minutes(), [0, 1, 3]);
});

test('cards that arrive together make one alert, and so do their repeats', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('a')); x.cards.upsert(x.card('b', { topicId: 't:2' })); x.cards.upsert(x.card('c'));
  await x.run(5000);
  assert.equal(x.sent.length, 1);
  assert.equal(x.sent[0].data.title, '3 things need you'); assert.equal(x.sent[0].data.badge, 3); assert.equal(x.sent[0].data.url, '/inbox');
  assert.deepEqual(x.sent[0].data.body.split(', ').sort(), ['Meta Ads', 'Website']);
  await x.run(MIN);
  assert.equal(x.sent.length, 2);
});

test('repeats due seconds apart join one alert', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('a')); await x.run(20_000);
  x.cards.upsert(x.card('b')); await x.run(5000);
  assert.equal(x.sent.length, 2);
  await x.run(MIN);
  assert.equal(x.sent.length, 3); assert.equal(x.sent[2].data.title, '2 things need you');
});

test('what was waiting before the first start is silent but counts in the badge', async (t) => {
  const x = setup(t); x.db.prepare("INSERT INTO kv(key,value) VALUES('sources.since',?)").run(String(NOON - 1));
  x.cards.upsert(x.card('old', { createdAt: NOON - 16 * MIN }));
  await x.run(3 * HOUR);
  assert.equal(x.sent.length, 0);
  x.cards.upsert(x.card('new')); await x.run(5000);
  assert.equal(x.sent[0].data.badge, 2); assert.equal(x.sent[0].data.title, 'Website');
});

test('a card made while the app was down still alerts', async (t) => {
  const x = setup(t); x.db.prepare("INSERT INTO kv(key,value) VALUES('sources.since',?)").run(String(NOON - 48 * HOUR));
  x.cards.upsert(x.card('late', { createdAt: NOON - 5 * HOUR })); await x.run(5000);
  assert.equal(x.sent.length, 1);
});

test('a reminder they set gets through mute and quiet hours', async (t) => {
  const x = setup(t, { quietFrom: '11:00', quietTo: '13:00' }); x.prefs('t:1', 1);
  x.cards.upsert(x.card('r:1', { source: 'event' })); x.cards.upsert(x.card('e:1', { source: 'event' })); await x.run(10 * MIN);
  assert.equal(x.sent.length, 1); assert.equal(x.sent[0].data.body, 'A reminder you set'); assert.equal(x.sent[0].data.tag, 'card:r:1');
});

test('an alert shows escaped text as it was written', async (t) => {
  const x = setup(t, { previews: true }); x.cards.upsert(x.card('m', { body: '> 2 \\& 3 \\[sic\\]' })); await x.run(5000);
  assert.match(x.sent[0].data.body, /2 & 3 \[sic\]/); assert.doesNotMatch(x.sent[0].data.body, /\\/);
});

/** Runs the real service worker file against a stand-in for its global scope. */
function worker(shown: { tag: string }[], caches: object = {}, fetch: () => unknown = () => {}) {
  const on: Record<string, (e: any) => void> = {}; const out: any[] = []; const open = shown.map((n) => ({ ...n, close() { open.splice(open.indexOf(this), 1); } }));
  const self = { addEventListener: (k: string, f: any) => { on[k] = f; }, navigator: { setAppBadge: async () => {}, clearAppBadge: async () => {} }, registration: { getNotifications: async () => [...open], showNotification: async (title: string, o: any) => { out.push([title, o.tag]); } } };
  new Function('self', 'location', 'caches', 'fetch', fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'))(self, { origin: 'https://x' }, caches, fetch);
  return { tags: () => open.map((n) => n.tag), out, push: async (e: object) => { let p: any; on.push({ ...e, waitUntil: (x: any) => { p = x; } }); await p; } };
}
test('the service worker clears the earlier alert, and leaves showing it to Safari', async () => {
  const a = worker([{ tag: 'card:a' }, { tag: 'card:a' }, { tag: 'card:b' }]);
  await a.push({ data: null, notification: { tag: 'card:a' } });
  assert.deepEqual(a.tags(), ['card:b']); assert.deepEqual(a.out, []);
  const b = worker([{ tag: 'card:a' }, { tag: 'cards' }, { tag: 'reports' }]);
  await b.push({ data: { json: () => ({ title: '3 things need you', tag: 'cards', url: '/inbox', badge: 3 }) } });
  assert.deepEqual(b.tags(), ['reports']); assert.deepEqual(b.out, [['3 things need you', 'cards']]);
});

test('a slow connection does not hold up an alert, or the next one would come beside it', async () => {
  const w = worker([], { has: async () => true }, () => new Promise(() => {})); const at = performance.now();
  await w.push({ data: null, notification: { tag: 'reply:dm', navigate: 'https://x/t/dm' } }); assert.ok(performance.now() - at < 3000);
});

test('a snoozed card waits, then alerts, and settling a snoozed one stops it', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('a')); await x.run(5000);
  x.cards.snooze('a', NOON + 2 * HOUR);
  await x.run(119 * MIN); assert.equal(x.sent.length, 1);
  await x.run(2 * MIN); assert.ok(x.sent.length >= 2); assert.equal(x.minutes()[1], 120);
  x.cards.snooze('a', NOON + 9 * HOUR); const n = x.sent.length;
  x.cards.settle('a', 'closed', 'Dismissed');
  await x.run(10 * HOUR); assert.equal(x.sent.length, n);
});

test('when a snooze ends the card comes back on screen once, muted or not', async (t) => {
  const x = setup(t); x.prefs('t:1', 1); x.cards.upsert(x.card('a')); x.cards.snooze('a', NOON + HOUR);
  const seen: string[] = []; x.bus.on((e) => { if (e.type === 'card') seen.push(e.card.id); });
  await x.run(59 * MIN); assert.deepEqual(seen, []); await x.run(10 * MIN); assert.deepEqual(seen, ['a']); assert.equal(x.sent.length, 0);
});

test('a failed press reminds after a minute instead of at once', async (t) => {
  const x = setup(t);
  x.cards.upsert(x.card('a')); await x.run(5000);
  x.cards.onPress('question', async () => { throw new Error('No'); });
  await x.cards.press('a', 'a', {}, { id: 'phone' } as Device);
  await x.run(30_000); assert.equal(x.sent.length, 1);
  await x.run(40_000); assert.equal(x.sent.length, 2);
});

test('quiet hours: questions alert once, the rest waits for the end', async (t) => {
  const x = setup(t, { quietFrom: '23:00', quietTo: '07:00' }, new Date(2026, 11, 22, 23, 30).getTime());
  x.cards.upsert(x.card('q')); x.cards.upsert(x.card('p', { source: 'custom' }));
  await x.push.notify({ title: 'Meta Ads: Hermes replied', body: 'x', url: '/t/t%3A2', tag: 'r2' });
  await x.push.notify({ title: 'Website: Hermes replied', body: 'x', url: '/t/t%3A1', tag: 'r1' });
  await x.run(5000);
  assert.equal(x.sent.length, 1); assert.equal(x.sent[0].data.body, 'Hermes has a question');
  await x.run(7 * HOUR); assert.equal(x.sent.length, 1);
  await x.push.notify({ title: 'Reminder', body: 'x', url: '/', tag: 'u', urgent: true });
  assert.equal(x.sent.length, 2, 'urgent goes through');
  x.prefs('t:1', 0, Date.now());
  await x.run(26 * MIN); assert.equal(x.sent.length, 2);
  await x.run(5 * MIN);
  const after = x.sent.slice(2).map((s) => s.data.title);
  assert.ok(after.includes('2 things need you'));
  assert.ok(after.includes('Meta Ads'), 'the reply already read was dropped');
});

test('several held updates become one', async (t) => {
  const x = setup(t, { quietFrom: '11:00', quietTo: '13:00' });
  for (const n of [1, 2]) await x.push.notify({ title: `Secret ${n}`, body: 'x', url: `/t/t%3A${n}`, tag: `r${n}` });
  await x.run(61 * MIN);
  assert.equal(x.sent.length, 1);
  assert.equal(x.sent[0].data.title, '2 updates from quiet hours'); assert.equal(x.sent[0].data.body, 'Website, Meta Ads');
});

test('muted topics stay silent except approvals, and unmuting takes effect', async (t) => {
  const x = setup(t); x.prefs('t:1', 1);
  x.cards.upsert(x.card('q')); assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/t/t%3A1', tag: 'r' }), 0);
  await x.run(5 * MIN); assert.equal(x.sent.length, 0);
  x.cards.upsert(x.card('ok', { source: 'approval' })); await x.run(5000);
  assert.equal(x.sent.length, 1); assert.equal(x.sent[0].data.body, 'Hermes needs your OK');
  x.cards.settle('ok', 'done', null); x.prefs('t:1', 0);
  await x.run(5000); assert.equal(x.sent.length, 2);
});

test('410 marks a subscription dead; other failures retry twice and never throw', async (t) => {
  const x = setup(t); x.device('ipad');
  x.answer((n) => (n === 1 ? 410 : 201));
  assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 't' }), 1);
  assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 't' }), 1);
  assert.equal((x.db.prepare('SELECT count(*) n FROM push_subs WHERE dead_at IS NOT NULL').get() as any).n, 1);
  let tries = 0; x.answer(() => { tries++; return 403; });
  assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 't' }), 0);
  await x.run(HOUR); assert.equal(tries, 3);
  assert.match((x.db.prepare('SELECT last_error e FROM push_subs WHERE dead_at IS NULL').get() as any).e, /BadJwtToken/);
  x.answer(() => 0); assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 't' }), 0);
  x.answer(() => 201); await x.run(MIN); const row = x.db.prepare('SELECT last_error e, last_ok_at o FROM push_subs WHERE dead_at IS NULL').get() as any;
  assert.equal(row.e, null); assert.ok(row.o);
});

test('an alert the phone already has is not sent again, even when the push service seemed not to answer', async (t) => {
  const x = setup(t); let tries = 0; x.answer(() => { tries++; return 0; }); const app = new Hono<Env>();
  app.use('*', async (c, next) => { c.set('device', { id: 'phone', name: 'phone' } as Device); await next(); }); x.push.register(app);
  const got = (tag: string) => app.request('/api/push/arrived', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tag, showing: [] }) });
  await got('reply:dm'); await x.run(5000); // an earlier one with the same name does not count
  await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 'reply:dm' }); assert.equal(tries, 1); await x.run(5000); assert.equal(tries, 2);
  await got('reply:t:1'); await got('reply:dm'); await x.run(HOUR); assert.equal(tries, 2);
});

test('a retry is dropped once the card is answered', async (t) => {
  const x = setup(t); let tries = 0; x.answer(() => { tries++; return 500; });
  x.cards.upsert(x.card('a')); await x.run(5000); assert.equal(tries, 1);
  x.cards.settle('a', 'done', null); await x.run(HOUR); assert.equal(tries, 1);
});

test('a removed device gets nothing', async (t) => {
  const x = setup(t); x.db.exec('UPDATE devices SET revoked_at=1');
  assert.equal(await x.push.notify({ title: 'a', body: 'b', url: '/', tag: 't' }), 0); assert.equal(x.sent.length, 0);
});

test('an empty ladder alerts once', async (t) => {
  const x = setup(t, { ladder: [] }); x.cards.upsert(x.card('a')); await x.run(5 * HOUR); assert.equal(x.sent.length, 1);
});

test('subscribe, status, test and unsubscribe routes', async (t) => {
  const x = setup(t); x.db.exec('DELETE FROM push_subs');
  const app = new Hono<Env>();
  app.onError((e, c) => c.json({ error: e.message }, (e instanceof HttpError ? e.status : 500) as 400));
  app.use('*', async (c, next) => { c.set('device', { id: 'phone' } as Device); await next(); });
  x.push.register(app);
  const post = (url: string, b: object) => app.request(url, { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } });
  const endpoint = 'https://web.push.apple.com/abc'; const keys = keyPair();
  for (const bad of ['http://web.push.apple.com/a', 'https://127.0.0.1/a', 'https://push.apple.com.evil.example/a', 'https://web.push.apple.com:9120/a', 'nope']) assert.equal((await post('/api/push/subscribe', { subscription: { endpoint: bad, keys } })).status, 400, bad);
  assert.equal((await post('/api/push/subscribe', { subscription: { endpoint, keys: { p256dh: 'x', auth: 'y' } } })).status, 400);
  assert.equal((await post('/api/push/subscribe', {})).status, 400);
  assert.equal((await post('/api/push/subscribe', { subscription: { endpoint: endpoint + 'old', keys } })).status, 200);
  for (let i = 0; i < 2; i++) assert.equal((await post('/api/push/subscribe', { subscription: { endpoint, keys } })).status, 200);
  assert.deepEqual(await (await post('/api/push/test', {})).json(), { sent: 1 });
  x.cards.upsert(x.card('a')); x.cards.upsert(x.card('old', { createdAt: 0 }));
  assert.deepEqual(await (await app.request('/api/push/status')).json(), { subscribed: 1, lastOkAt: NOON, arrivedAt: null, lastError: null, waiting: 1 });
  assert.equal((await app.request('/api/push/arrived', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"tag":"test","showing":["test"]}' })).status, 200);
  assert.equal((await (await app.request('/api/push/status')).json() as any).arrivedAt, NOON, 'the device said so itself');
  await post('/api/push/unsubscribe', { endpoint });
  assert.equal((await (await app.request('/api/push/status')).json() as any).subscribed, 0);
});

test('alert keys are made once, privately, and the real sender signs for the right service', async (t) => {
  const db = openStore(':memory:'); const bus = createBus(); const settings = { get: () => DEFAULTS, set: () => DEFAULTS };
  const a = createPush(db, bus, settings); const file = path.join(process.env.HERMES_PWA_DATA!, 'keys/vapid.json');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(createPush(db, bus, settings).vapidKey(), a.vapidKey());
  assert.equal(Buffer.from(a.vapidKey(), 'base64url').length, 65);

  const https = (await import('node:https')).default; let seen: any = null;
  t.mock.method(https, 'request', (o: any, done: any) => { seen = o; const res: any = { statusCode: 201, headers: {}, on: (e: string, f: any) => { if (e === 'end') setImmediate(f); } }; return { on() {}, write(b: Buffer) { seen.size = b.length; }, end() { done(res); } }; });
  db.exec("INSERT INTO devices(id,name,token_hash,created_at,last_seen_at) VALUES('d','d','h',0,0)");
  const k = keyPair();
  db.prepare("INSERT INTO push_subs(id,device_id,endpoint,p256dh,auth,created_at) VALUES('s','d','https://web.push.apple.com/x',?,?,0)").run(k.p256dh, k.auth);
  assert.equal(await a.notify({ title: 'é'.repeat(500), body: '漢'.repeat(5000), url: '/', tag: 't', urgent: true }), 1);
  assert.equal(seen.hostname, 'web.push.apple.com'); assert.equal(seen.headers.Urgency, 'high'); assert.ok(seen.headers.TTL > 0); assert.ok(seen.size < 4096);
  const claims = JSON.parse(Buffer.from(/t=[^.]+\.([^.]+)/.exec(seen.headers.Authorization)![1], 'base64url').toString());
  assert.equal(claims.aud, 'https://web.push.apple.com'); assert.equal(claims.sub, 'https://mac.example.ts.net:8447'); assert.ok(claims.exp > Date.now() / 1000);
});
