import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Card, HookEvent, LiveEvent, Message, TimelineItem, TimelinePage } from '../shared/types.ts';

// Just enough of a browser for the real store: a stream to push into, a fetch to answer and storage that outlives a reload.
const every = globalThis.setInterval; globalThis.setInterval = ((...a: Parameters<typeof every>) => every(...a).unref()) as typeof every;
class Stream extends EventTarget { static CLOSED = 2; static now: Stream; readyState = 1; onmessage: any; onerror: any; constructor() { super(); Stream.now = this; } close() {} }
const disk = new Map<string, string>();
const storage = { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { disk.set(k, v); }, removeItem: (k: string) => { disk.delete(k); } };
let answer: (path: string, init: any) => unknown = () => null; const asked: string[] = [];
const define = (o: Record<string, unknown>) => { for (const [k, value] of Object.entries(o)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); };
define({ EventSource: Stream, localStorage: storage, navigator: {}, document: Object.assign(new EventTarget(), { visibilityState: 'visible' }), addEventListener: () => {}, fetch: async (path: string, init: any) => { asked.push(`${init.method} ${path}`); const body = await answer(path, init); return { ok: true, status: 200, json: async () => body }; } });
const load = async (n: number) => await import(`../src/lib/store.ts?${n}`) as typeof import('../src/lib/store.ts');
let s = await load(0); let n = 0; let seq = 1;
const live = (e: LiveEvent) => Stream.now.onmessage({ lastEventId: String(seq++), data: JSON.stringify(e) });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const NOW = Date.now();
const msg = (i: number, role: Message['role'] = 'assistant', text = `line ${i}`): TimelineItem => ({ type: 'message', at: NOW + i, message: { id: `m:${i}`, topicId: 't:1', role, text, at: NOW + i, media: [], via: 'app' } });
const card = (id: string, more: Partial<Card> = {}): Card => ({ id, source: 'event', topicId: 't:1', title: id, body: '', media: [], actions: [], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: NOW, updatedAt: NOW, ...more });
/** The computer: a topic of `have` messages in pages of 40, that takes a message only while `up`. */
let have: TimelineItem[] = []; let up = true;
const mac = (path: string): unknown => {
  if (!up) throw new TypeError('offline');
  if (path.includes('/timeline')) { const before = Number(new URL(path, 'http://x').searchParams.get('before')) || Infinity; const all = have.filter((i) => i.at < before); const items = all.slice(-40); return { items, before: all.length > 40 ? items[0].at : null } satisfies TimelinePage; }
  if (path.endsWith('/send')) return { state: 'queued' };
  return null;
};
const feed = () => s.useApp.getState().feeds['t:1'];
const ids = () => feed().items.map(s.key);
beforeEach(async () => { disk.clear(); have = []; up = true; answer = mac; s = await load(++n); s.connect(); asked.length = 0; });

test('a message that could not go out survives reconnecting and closing the app, then leaves once it is sent', async () => {
  have = [msg(1)]; await s.loadFeed('t:1'); up = false;
  assert.equal(await s.send('t:1', 'the long careful one'), false); up = true;
  live({ type: 'refresh', topicId: 't:1' }); await tick();
  const last = () => (feed().items.at(-1) as { message: Message }).message; assert.deepEqual([last().text, last().delivery], ['the long careful one', 'failed']);
  s = await load(++n); await s.loadFeed('t:1'); assert.deepEqual([last().text, last().delivery], ['the long careful one', 'failed']);
  assert.equal(await s.send('t:1', last().text, { clientId: last().clientId }), true);
  s = await load(++n); await s.loadFeed('t:1'); assert.deepEqual(ids(), ['m:1']);
});

test('a message is safe while it is still on its way, and is not shown twice when it did arrive', async () => {
  await s.loadFeed('t:1'); let go = () => {}; answer = (p) => (p.endsWith('/send') ? new Promise((ok) => { go = () => ok({ state: 'queued' }); }) : mac(p));
  const sending = s.send('t:1', 'hello there'); await tick(); await s.loadFeed('t:1'); assert.equal((feed().items[0] as { message: Message }).message.delivery, 'sending');
  const killed = disk.get('unsent')!; go(); await sending; assert.equal(disk.get('unsent'), '[]');
  // The app was closed before the answer came, but Hermes has the message.
  disk.set('unsent', killed); have = [msg(50, 'you', 'hello there')]; s = await load(++n); await s.loadFeed('t:1'); assert.deepEqual(ids(), ['m:50']); assert.equal(disk.get('unsent'), '[]');
});

test('a message they give up on goes away for good', async () => {
  await s.loadFeed('t:1'); up = false; await s.send('t:1', 'never mind', { clientId: 'client-1' }); up = true;
  s.dropUnsent('t:1', 'client-1'); await s.loadFeed('t:1'); assert.deepEqual(ids(), []); assert.ok(asked.includes('DELETE /api/scheduled/client-1'));
});

test('a message that failed long ago stays put when newer ones come in', async () => {
  have = Array.from({ length: 60 }, (_x, i) => msg(i + 1)); have.splice(5, 0, { type: 'message', at: NOW + 5.5, message: { id: 's:old', clientId: 'old', topicId: 't:1', role: 'you', text: 'pay them', at: NOW + 5.5, media: [], via: 'app', delivery: 'failed' } });
  await s.loadFeed('t:1'); await s.loadFeed('t:1', true); assert.ok(ids().includes('s:old')); have.push(msg(61)); await s.loadFeed('t:1'); assert.equal(ids().filter((i) => i === 's:old').length, 1); assert.equal(ids().length, 62);
});

test('answering a card takes its alert down, and leaves the others', async () => {
  const shut: string[] = []; const n = (tag: string) => ({ tag, close: () => shut.push(tag) });
  define({ navigator: { serviceWorker: { getRegistration: async () => ({ getNotifications: async () => ['card:a', 'card:b', 'reply:t:1'].map(n) }) } } });
  s.useApp.setState({ open: [card('a'), card('b')] }); s.putCard(card('a', { state: 'done' })); await tick(1100); define({ navigator: {} }); assert.deepEqual(shut, ['card:a']);
});

test('a long absence leaves no hole in the middle', async () => {
  have = Array.from({ length: 60 }, (_x, i) => msg(i + 1)); await s.loadFeed('t:1'); await s.loadFeed('t:1', true); assert.equal(ids().length, 60);
  have.push(...Array.from({ length: 10 }, (_x, i) => msg(i + 61))); await s.loadFeed('t:1'); assert.equal(ids().length, 70, 'pages that join up are kept');
  have.push(...Array.from({ length: 100 }, (_x, i) => msg(i + 71)));
  s.putCard(card('new', { createdAt: NOW + 165 })); have.push({ type: 'card', at: NOW + 165, card: card('new', { createdAt: NOW + 165 }) }); have.sort((a, b) => a.at - b.at);
  await s.loadFeed('t:1'); while (feed().before) await s.loadFeed('t:1', true);
  assert.deepEqual(ids(), have.map(s.key));
});

test('the end of a snooze brings the card back to Needs you', async () => {
  const c = card('back'); answer = (p) => (p === '/api/cards/open' ? [c] : mac(p)); s.useApp.setState({ open: [c] });
  s.putCard({ ...c, snoozedUntil: Date.now() + 60_000 }); assert.equal(s.useApp.getState().open!.length, 0);
  live({ type: 'badge', open: 1 }); await tick(); assert.deepEqual(s.useApp.getState().open!.map((x) => x.id), ['back']);
  asked.length = 0; live({ type: 'badge', open: 1 }); await tick(); assert.deepEqual(asked, [], 'nothing to fetch when the count already agrees');
});

test('a press nobody confirmed stays in Needs you', () => {
  s.useApp.setState({ open: [card('odd')] }); s.putCard(card('odd', { state: 'unknown', result: 'Not confirmed' })); assert.equal(s.useApp.getState().open!.length, 1);
  s.putCard(card('odd', { state: 'closed' })); assert.equal(s.useApp.getState().open!.length, 0);
});

test('a slow look at the turn cannot undo its end', async () => {
  let go = () => {}; answer = (p) => (p.endsWith('/turn') ? new Promise((ok) => { go = () => ok({ topicId: 't:1', state: 'working', startedAt: 1, draft: 'Hal', steps: [], note: null }); }) : mac(p));
  let look = s.loadTurn('t:1'); live({ type: 'turn', turn: { topicId: 't:1', state: 'idle', startedAt: null, draft: '', steps: [], note: null } }); go(); await look;
  assert.equal(s.useApp.getState().turns['t:1'].state, 'idle');
  look = s.loadTurn('t:1'); go(); await look; assert.equal(s.useApp.getState().turns['t:1'].state, 'working');
});

test('an alert lands in its open topic as it happens', async () => {
  have = [msg(1)]; await s.loadFeed('t:1'); const event: HookEvent = { id: 'pay', source: 'generic', type: 'paid', title: 'Paid', body: '', url: null, severity: 'good', topicId: 't:1', at: NOW + 5, test: false };
  live({ type: 'event', event }); live({ type: 'event', event }); assert.deepEqual(ids(), ['m:1', 'pay']); assert.equal(s.useApp.getState().events.length, 1);
});

/** The phone's own store, which outlives the page. */
const shelves = new Map<string, Map<string, string>>(); const full = (u: string) => new URL(u, 'https://hermes.test').href;
const phone = { has: async (n: string) => shelves.has(n), keys: async () => [...shelves.keys()], delete: async (n: string) => shelves.delete(n), open: async (n: string) => { const m = shelves.get(n) ?? new Map<string, string>(); shelves.set(n, m); return { put: async (u: string, r: Response) => { m.set(full(u), await r.text()); }, match: async (u: string | { url: string }) => { const t = m.get(full(typeof u === 'string' ? u : u.url)); return t === undefined ? undefined : new Response(t); }, delete: async (u: { url: string }) => m.delete(u.url), keys: async () => [...m.keys()].map((url) => ({ url })) }; } };
const ME = { device: {}, build: 'x', link: 'live', vapidKey: '', settings: {} } as any;
const reopen = async () => { s = await import(`../src/lib/store.ts?${++n}`) as typeof s; };

test('a chat opened again is there before the computer answers, and what the computer says then takes its place', async () => {
  define({ caches: phone }); shelves.clear(); s.signedIn(ME); have = [msg(1), msg(2)]; await s.loadFeed('t:1'); await tick(20);
  let reply = () => {}; answer = (p) => (p.includes('/timeline') ? new Promise((ok) => { const r = mac(p); reply = () => ok(r); }) : mac(p)); have.push(msg(3));
  await reopen(); s.useApp.setState({ me: ME }); await s.restore('t:1'); s.openFeed('t:1'); assert.deepEqual([ids(), feed().stale], [['m:1', 'm:2'], true]);
  const load = s.loadFeed('t:1'); await tick(); assert.deepEqual(ids(), ['m:1', 'm:2']); reply(); await load; assert.deepEqual([ids(), feed().stale], [['m:1', 'm:2', 'm:3'], false]);
});

test('an alert brings its chat along: the new words show even while the computer is out of reach', async () => {
  define({ caches: phone }); shelves.clear(); s.signedIn(ME); have = [msg(1)]; await s.loadFeed('t:1'); await tick(20);
  // What public/sw.js does when the alert arrives.
  await (await phone.open('chats-v1')).put('/api/topics/t%3A1/timeline', new Response(JSON.stringify({ items: [msg(1), msg(2)], before: null }))); up = false;
  await s.loadFeed('t:1'); await tick(20); assert.deepEqual([ids(), feed().stale], [['m:1', 'm:2'], true]);
});

test('signing out leaves nothing of the chats on the phone, not even from an answer still on its way', async () => {
  define({ caches: phone }); shelves.clear(); s.signedIn(ME); have = [msg(1)]; await s.loadFeed('t:1'); await tick(20); assert.ok(shelves.has('chats-v1'));
  let reply = () => {}; answer = (p) => new Promise((ok) => { reply = () => ok(mac(p)); }); const late = s.loadFeed('t:1'); await tick(); s.forgetPhone(); await tick(); reply(); await late; await tick(20);
  assert.equal(shelves.has('chats-v1'), false); await reopen(); await s.restore('t:1'); s.openFeed('t:1'); assert.equal(feed(), undefined);
});

test('the same notice is never stacked on itself', () => { for (let i = 0; i < 3; i++) s.toast('No luck', true); s.toast('Other'); assert.deepEqual(s.useApp.getState().toasts.map((t) => t.text), ['No luck', 'Other']); });

test('a question answered since is not left open from the copy on the phone', async () => {
  define({ caches: phone }); shelves.clear(); s.signedIn(ME); const card = { type: 'card', at: NOW - 100 * 60_000 + 3, card: { id: 'c1', state: 'open', at: 1 } } as any;
  have = [msg(1), msg(2)]; answer = (p) => (p.includes('/timeline') ? { items: [msg(1), card, msg(2), msg(3)].sort((a, b) => a.at - b.at), before: 5 } : mac(p)); await s.loadFeed('t:1'); await tick(20); await reopen(); s.useApp.setState({ me: ME }); await s.restore('t:1'); s.openFeed('t:1'); assert.equal(feed().stale, true);
  answer = (p) => (p.includes('/timeline') ? { items: [msg(3), msg(4)], before: 9 } : mac(p)); await s.loadFeed('t:1'); assert.deepEqual([ids(), feed().before], [['m:3', 'm:4'], 9]);
});

test('a message they removed does not come back from the copy on the phone', async () => {
  define({ caches: phone }); shelves.clear(); s.signedIn(ME); const failed = { type: 'message', at: NOW, message: { ...(msg(2) as any).message, id: 's:gone', clientId: 'gone', role: 'you', delivery: 'failed' } } as any;
  answer = (p) => (p.includes('/timeline') ? { items: [msg(1), failed], before: null } : mac(p)); await s.loadFeed('t:1'); assert.ok(ids().includes('s:gone')); s.dropUnsent('t:1', 'gone'); await tick(20);
  await reopen(); await s.restore('t:1'); s.openFeed('t:1'); assert.deepEqual(ids(), ['m:1']);
});

test('signing in again asks for everything, not only for what came since the last time', async () => {
  const urls: string[] = []; define({ EventSource: class extends Stream { constructor(u: string) { super(); urls.push(u); } } }); live({ type: 'topics', topics: [] }); s.connect(); s.forgetPhone(); s.connect();
  assert.match(urls[0], /from=\d/); assert.equal(urls[1], '/api/live'); define({ EventSource: Stream });
});
