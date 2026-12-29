import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import type { Category, SearchHit, TimelinePage, Topic, TopicSession } from '../shared/types.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-bots-')); const H = path.join(root, 'hermes');
for (const b of ['quill', 'robin', 'idle']) fs.mkdirSync(path.join(H, 'profiles', b), { recursive: true });
Object.assign(process.env, { HERMES_HOME: H, HERMES_PWA_DATA: path.join(root, 'data'), HERMES_PWA_SOURCES: '0' }); console.error = () => {};
const store = (at: string) => { const d = new DatabaseSync(path.join(at, 'state.db')); d.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE sessions(id TEXT PRIMARY KEY, session_key TEXT, chat_id TEXT, source TEXT DEFAULT 'telegram', started_at REAL, title TEXT);
CREATE TABLE gateway_routing(scope TEXT DEFAULT '', session_key TEXT, entry_json TEXT, updated_at REAL, PRIMARY KEY(scope, session_key));
CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL, platform_message_id TEXT, _compressed_summary INTEGER DEFAULT 0, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_kind TEXT, display_order INTEGER, tool_name TEXT);
CREATE VIRTUAL TABLE messages_fts USING fts5(content);`); return d; };
const main = store(H); const quill = store(path.join(H, 'profiles/quill')); const robin = store(path.join(H, 'profiles/robin'));
const { GROUP_CHAT } = await import('../server/config.ts'); const { build } = await import('../server/index.ts');
const T0 = Date.now() - 3_600_000; let clock = T0;
const chat = (d: DatabaseSync, id: string, owner: string, title: string | null, source = 'gui') => d.prepare('INSERT INTO sessions(id,chat_id,session_key,source,started_at,title) VALUES(?,?,?,?,?,?)').run(id, owner, `k:${owner}`, source, (clock += 1000) / 1000, title);
const say = (d: DatabaseSync, sid: string, role: string, text: string) => { const { lastInsertRowid: n } = d.prepare('INSERT INTO messages(session_id,role,content,timestamp) VALUES(?,?,?,?)').run(sid, role, text, (clock += 1000) / 1000); d.prepare('UPDATE messages SET display_order=id WHERE id=?').run(n); d.prepare('INSERT INTO messages_fts(rowid,content) VALUES(?,?)').run(n, text); return `${n}`; };
main.prepare('INSERT INTO sessions(id,session_key,started_at) VALUES(?,?,?)').run('s1', 'x', T0 / 1000);
main.prepare('INSERT INTO gateway_routing(session_key,entry_json,updated_at) VALUES(?,?,?)').run(`agent:main:telegram:group:${GROUP_CHAT}:1`, '{"session_id":"s1"}', T0); say(main, 's1', 'assistant', 'Main says penguin');
// Robin has a chat already, and one on Telegram that is somebody's own.
chat(robin, 'b1', 'b1', 'Bot Chat'); say(robin, 'b1', 'user', 'Morning'); say(robin, 'b1', 'assistant', 'Run first, penguin later'); chat(robin, 'tg', 'tg', 'Private', 'telegram'); say(robin, 'tg', 'assistant', 'A private penguin');

/** Hermes at the other end of one line. */
const calls: { bot: string; m: string; p: any }[] = []; const made: string[] = []; let running = false; let gone = '';
class Line extends EventEmitter {
  state = 'connecting'; bot: string; constructor(bot: string) { super(); this.bot = bot; }
  start() { made.push(this.bot); setTimeout(() => { this.state = 'live'; this.emit('up'); }, 5); } stop() { made.push(`-${this.bot}`); this.state = 'down'; } decline() {}
  async ready() { while (this.state !== 'live') await new Promise((r) => setTimeout(r, 2)); }
  async rpc(m: string, p: any = {}) {
    calls.push({ bot: this.bot, m, p });
    if (m === 'profiles.list') return { profiles: [{ name: 'default' }, { name: 'quill', description: 'Quill - Writes quotations' }, { name: 'robin', description: 'Robin - Keeps habits' }, { name: 'idle', description: 'Idle One - Waits' }, { name: 'secret', description: 'Shared - Not ours' }] };
    if (m === 'session.create') { if (!p.title) return { session_id: `app-${randomUUID()}` }; const id = `${this.bot}-1`; chat(quill, id, id, p.title); return { session_id: id }; }
    if (m === 'session.resume') return { session_id: p.session_id, execution_generation: 1, revision: 4, running, prompts: [] };
    if (m === 'prompt.submit') return { admission_id: randomUUID() };
    if (m === 'session.mutate') { if (p.operation === 'delete') gone = p.session_id; if (p.operation === 'reset') { chat(quill, 'quill-2', p.session_id, null); } return {}; }
    if (m === 'model.options') return { providers: [{ slug: 'codex', name: 'Codex', authenticated: true, models: ['m1', 'm2'] }] };
    if (m === 'session.info') return { model: 'm1', provider: 'codex' };
    return {};
  }
}
const { app, ctx, gw } = await build({ dbFile: ':memory:', connect: false, call: (b) => new Line(b) as any });
const hub = new Line('main'); Object.assign(gw as any, { rpc: hub.rpc.bind(hub), state: 'live' }); const pushes: any[] = []; (ctx.push as any).notify = async (n: any) => { pushes.push(n); return 1; };
ctx.db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,fresh_at) VALUES(?,?,?,?,?,?)').run('dev1', 'x', createHash('sha256').update('tok').digest('hex'), T0, T0, Date.now());
const J = async <T = any>(url: string, json?: unknown, method = json ? 'POST' : 'GET') => (await app.request(`http://localhost:9140${url}`, { method, headers: { host: 'localhost:9140', origin: 'http://localhost:9140', cookie: 'hermes_pwa=tok', 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined })).json() as Promise<T>;
const until = async (what: string, f: () => unknown, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await f()) return; assert.fail(`never happened: ${what}`); };
const t = (id: string) => ctx.topics.get(id) as Topic; const of = (bot: string, m: string) => calls.filter((c) => c.bot === bot && c.m === m); const Q = '/api/topics/bot%3Aquill';
gw.emit('up'); await until('bots are chats', () => t('bot:quill') && t('bot:robin')?.last);
after(() => { for (const d of [main, quill, robin]) d.close(); fs.rmSync(root, { recursive: true, force: true }); setTimeout(() => process.exit(), 200).unref(); });

test('every bot is a chat by itself, and only one that has been written to keeps a line open', async () => {
  assert.deepEqual([t('bot:quill').kind, t('bot:quill').name, t('bot:quill').bot, t('bot:quill').sessionId], ['bot', 'Quill', { id: 'quill', role: 'Writes quotations', paused: false }, null]);
  assert.equal(t('bot:robin').last!.text, 'Run first, penguin later'); await until('robin is on the line', () => made.includes('robin')); assert.ok(!made.includes('quill') && !made.includes('idle')); assert.ok(!t('bot:default')); assert.ok(!t('bot:secret') && !made.includes('secret'), 'a bot that belongs to someone else has no chat here');
  const p = await J<TimelinePage>('/api/topics/bot%3Arobin/timeline'); assert.deepEqual(p.items.map((i) => i.type === 'message' && [i.message.id, i.message.text]), [['m:robin:1', 'Morning'], ['m:robin:2', 'Run first, penguin later']]);
  assert.deepEqual((await J<TimelinePage>(`${Q}/timeline`)).items, []);
});

test('the first message opens the line and makes the chat Hermes itself keeps with that bot, once', async () => {
  const one = (text: string) => J(`${Q}/send`, { text, clientId: randomUUID() }); const r = await Promise.all([one('Hi Quill'), one('And this')]); assert.deepEqual(r.map((x) => x.state), ['queued', 'queued']);
  assert.deepEqual(of('quill', 'session.create').map((c) => c.p), [{ title: 'Bot Chat', source: 'gui', hidden: true, follow_profile_config: true }]);
  assert.deepEqual(of('quill', 'prompt.submit').map((c) => c.p.session_id), ['quill-1', 'quill-1']); assert.equal(of('main', 'prompt.submit').length, 0);
  const line = (ctx.topics.line('bot:quill')!.gw as any) as Line; line.emit('event', { type: 'message.start', session_id: 'quill-1', payload: {} }); assert.equal((await J(`${Q}/turn`)).state, 'working');
  ctx.settings.set({ notifyReplies: 'always' }); say(quill, 'quill-1', 'user', 'Hi Quill'); say(quill, 'quill-1', 'assistant', 'Which penguin client?'); line.emit('event', { type: 'message.complete', session_id: 'quill-1', payload: { text: 'Which penguin client?', outcome: 'completed' } });
  assert.deepEqual([pushes.at(-1).title, pushes.at(-1).url], ['Quill replied', '/t/bot%3Aquill']); await until('on the list', () => t('bot:quill').last?.text === 'Which penguin client?');
});

test('its model, its older chats, search and a stored message come from that bot alone', async () => {
  assert.equal((await J(`${Q}/models`)).current.model, 'm1'); await J(`${Q}/model`, { model: 'm2', provider: 'codex' }); assert.deepEqual(of('quill', 'session.mutate').at(-1)!.p.operation, 'model');
  const hits = await J<SearchHit[]>('/api/search?q=penguin'); assert.deepEqual(hits.map((h) => [h.topicId, h.messageId]).sort(), [['bot:quill', 'm:quill:2'], ['bot:robin', 'm:robin:2'], ['t:1', 'm:1']]); // never what stands in a bot's Telegram
  assert.equal((await J(`${Q}/fresh`, {})).note, 'Quill starts fresh. The older chat is kept.'); assert.equal(t('bot:quill').sessionId, 'quill-2'); assert.equal(ctx.topics.line('bot:quill')!.sessionId, 'quill-1');
  assert.deepEqual((await J<TopicSession[]>(`${Q}/sessions`)).map((s) => [s.id, s.current]), [['quill-2', true], ['quill-1', false]]); assert.equal((await J<TimelinePage>(`${Q}/timeline`)).items.filter((i) => i.type === 'message' && i.message.id.startsWith('m:')).length, 2);
});

test('a paused bot says so and takes nothing until it is on again', async () => {
  const mark = path.join(H, 'profiles/robin/gateway.parked'); fs.writeFileSync(mark, ''); ctx.topics.touch('bot:robin'); await until('paused', () => t('bot:robin').bot!.paused && made.includes('-robin'));
  const r = await J('/api/topics/bot%3Arobin/send', { text: 'x', clientId: randomUUID() }); assert.deepEqual([r.code, r.error], ['bot_paused', 'Robin is paused. Turn it on first.']); fs.rmSync(mark);
});

test('categories hold chats and bots, and lose only their name when they go', async () => {
  const work = await J<Category>('/api/categories', { name: '  Work ' }); const home = await J<Category>('/api/categories', { name: 'Home' }); assert.equal((await J('/api/categories', { name: 'work' })).id, work.id);
  assert.equal((await J('/api/topics/t%3A1', { category: work.id }, 'PATCH')).category, work.id); await J(Q, { category: work.id }, 'PATCH'); assert.equal((await J(Q, { category: 'nope' }, 'PATCH')).category, work.id);
  const side = await J<Topic>('/api/topics', { name: 'Side', category: home.id }); assert.equal(side.category, home.id);
  await J(`/api/categories/${home.id}`, { to: 0 }, 'PATCH'); await J(`/api/categories/${work.id}`, { name: 'Clients' }, 'PATCH'); assert.deepEqual(ctx.settings.get().categories.map((c) => c.name), ['Home', 'Clients']); assert.equal((await J(`/api/categories/${work.id}`, { name: 'home' }, 'PATCH')).code, 'taken');
  await J(`/api/categories/${work.id}`, undefined, 'DELETE'); await until('let go', () => t('t:1').category === null && t('bot:quill').category === null); assert.equal((await J('/api/categories', { name: ' ' })).code, 'no_name');
});

test('unread by hand, archive and remove change only this app', async () => {
  const one = '/api/topics/t%3A1'; await J(`${one}/read`, {}); assert.equal((await J(one, { unread: true }, 'PATCH')).unread, 1); await J(`${one}/read`, {}); await until('read', () => t('t:1').unread === 0);
  assert.equal((await J(one, { archived: true }, 'PATCH')).away, 'archived'); assert.deepEqual((await J<Topic[]>('/api/topics?archived=1')).map((x) => x.id), ['t:1']); assert.equal((await J(one, { archived: false }, 'PATCH')).away, null); assert.equal((await J('/api/topics/dm', { archived: true }, 'PATCH')).code, 'stays');
  assert.deepEqual(await J(one, undefined, 'DELETE'), { ok: true }); assert.equal(t('t:1').away, 'removed'); assert.equal(of('main', 'session.mutate').length, 0);
  clock = Date.now() + 1000; say(main, 's1', 'assistant', 'Something new'); ctx.topics.touch('t:1'); await until('back with the next message', () => t('t:1').away === null);
});

test('delete is for good where the chat is ours, waits for a running turn, and leaves the bot', async () => {
  running = true; assert.equal((await J(Q, undefined, 'DELETE')).code, 'busy'); assert.equal(gone, ''); running = false;
  quill.exec("DELETE FROM sessions"); assert.deepEqual(await J(Q, undefined, 'DELETE'), { ok: true }); assert.equal(gone, 'quill-1'); assert.deepEqual([t('bot:quill').sessionId, t('bot:quill').last], [null, null]);
  const { id } = await J<Topic>('/api/topics', { name: 'Old' }); await J(`/api/topics/${encodeURIComponent(id)}`, { archived: true }, 'PATCH'); assert.deepEqual(await J(`/api/topics/${encodeURIComponent(id)}`, undefined, 'DELETE'), { ok: true }); assert.equal(gone, id.slice(4)); assert.ok(!(await J<Topic[]>('/api/topics?archived=1')).some((x) => x.id === id));
});
