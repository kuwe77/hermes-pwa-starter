import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, test } from 'node:test';
import type { Card, TimelinePage, Topic } from '../shared/types.ts';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-chat-'));
const H = path.join(root, 'hermes'); fs.mkdirSync(H, { recursive: true });
Object.assign(process.env, { HERMES_HOME: H, HERMES_PWA_DATA: path.join(root, 'data'), HERMES_PWA_SOURCES: '0' });
console.error = () => {};
const h = new DatabaseSync(path.join(H, 'state.db'));
h.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE sessions(id TEXT PRIMARY KEY, session_key TEXT, source TEXT DEFAULT 'telegram', started_at REAL, title TEXT);
CREATE TABLE gateway_routing(scope TEXT DEFAULT '', session_key TEXT, entry_json TEXT, updated_at REAL, PRIMARY KEY(scope, session_key));
CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL, platform_message_id TEXT, _compressed_summary INTEGER DEFAULT 0, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_kind TEXT, display_order INTEGER, tool_name TEXT);
CREATE VIRTUAL TABLE messages_fts USING fts5(content);`);
const { RpcError } = await import('../server/hermes/link.ts');
const { GROUP_CHAT } = await import('../server/config.ts');
const { build } = await import('../server/index.ts');
const { planNow, saidAround } = await import('../server/hermes/history.ts');

const MIN = 60_000, HOUR = 60 * MIN; const T0 = Date.now();
const keyOf = (n: number | string) => `agent:main:telegram:group:${GROUP_CHAT}:${n}`;
const session = (id: string, key: string | null, at = T0 - HOUR, source = 'telegram') => h.prepare('INSERT OR IGNORE INTO sessions(id,session_key,started_at,source) VALUES(?,?,?,?)').run(id, key, at / 1000, source);
const route = (n: number | string, sid: string, at?: number) => { session(sid, keyOf(n), at); h.prepare('INSERT OR REPLACE INTO gateway_routing(session_key,entry_json,updated_at) VALUES(?,?,?)').run(keyOf(n), JSON.stringify({ session_id: sid }), Date.now()); };
let seq = 0;
const say = (sid: string, role: string, text: string, at: number) => { seq++; h.prepare('INSERT INTO messages(id,session_id,role,content,timestamp,display_order) VALUES(?,?,?,?,?,?)').run(seq, sid, role, text, at / 1000, seq); h.prepare('INSERT INTO messages_fts(rowid,content) VALUES(?,?)').run(seq, text); return `m:${seq}`; };
const TOPICS = Array.from({ length: 44 }, (_x, i) => i + 1); for (const n of TOPICS) route(n, `s${n}`);

const { app, ctx, gw } = await build({ dbFile: ':memory:', connect: false });
const calls: [string, any][] = []; const pushes: any[] = []; const declined: string[] = [];
/** What the fake Hermes says, by method and session, else by method. */
/** The sessions Hermes makes for the next new chats, in order. */
const born: string[] = [];
const says: Record<string, (p: any) => any> = { 'session.resume': (p) => ({ session_id: p.session_id, execution_generation: 1, running: false, prompts: [] }), 'prompt.submit': () => ({ admission_id: randomUUID() }), 'session.interrupt': () => ({}), 'session.create': () => ({ session_id: born.shift()! }) };
const link = gw as any;
link.rpc = async (m: string, p: any = {}) => { calls.push([m, p]); const f = says[`${m} ${p.session_id}`] ?? says[m]; if (!f) throw new Error(`no fake for ${m}`); return f(p); };
link.decline = (id: string) => { declined.push(id); };
link.state = 'live';
(ctx.push as any).notify = async (n: any) => { pushes.push(n); return 1; };
ctx.db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,fresh_at) VALUES(?,?,?,?,?,?)').run('dev1', 'x', createHash('sha256').update('tok').digest('hex'), T0, T0, T0);
const J = async <T = any>(url: string, json?: unknown, method = json ? 'POST' : 'GET') => (await app.request(`http://localhost:9140${url}`, { method, headers: { host: 'localhost:9140', origin: 'http://localhost:9140', cookie: 'hermes_pwa=tok', 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined })).json() as Promise<T>;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, f: () => unknown, ms = 9000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await f()) return; assert.fail(`never happened: ${what}`); };
const ev = (type: string, session_id: string, payload: any = {}, more: any = {}) => gw.emit('event', { type, session_id, payload, ...more });
const card = (id: string) => ctx.cards.get(`q:${id}`)!;
const press = (id: string, actionId: string, more = {}) => J<Card>(`/api/cards/${encodeURIComponent(`q:${id}`)}/press`, { actionId, ...more });
const sentTo = (sid: string) => calls.filter(([m, p]) => m === 'prompt.submit' && p.session_id === sid).map(([, p]) => p.text as string);
const line = (n: number, more = '') => J<TimelinePage>(`/api/topics/t:${n}/timeline?x=1${more}`);
const ids = (p: TimelinePage) => p.items.map((i) => (i.type === 'message' ? i.message.id : i.type === 'card' ? i.card.id : i.event.id));
const topic = (n: number | string) => ctx.topics.get(`t:${n}`) as Topic;
const report = (id: string, n: number, at: number) => ctx.cards.upsert({ id, source: 'cron', topicId: `t:${n}`, title: `Report ${id}`, body: '', media: [], actions: [], state: 'info', result: null, needsYou: false, liveUntil: null, snoozedUntil: null, createdAt: at, updatedAt: at });
const alertOf = (id: string, n: number, at: number) => { const event = { id, source: 'generic', type: 'paid', title: `Payment ${id}`, body: '', url: null, severity: 'good' as const, topicId: `t:${n}`, at, test: false }; ctx.db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,?,0)').run(id, 'generic', 'paid', event.title, '', null, 'good', event.topicId, at, at); ctx.bus.emit({ type: 'event', event }); };
const ask = (sid: string, id: string, approval = false, more = {}) => ev(approval ? 'approval.request' : 'clarify.request', sid, approval ? { kind: 'approval', prompt_id: id, execution_generation: 1, command: 'ls', description: 'List files', choices: ['once', 'deny', 'always'], ...more } : { prompt_id: id, execution_generation: 1, question: 'Which one?', choices: ['A', 'B'], ...more });
gw.emit('up'); await until('every topic attached', () => calls.filter(([m]) => m === 'session.resume').length >= TOPICS.length);
after(() => { h.close(); clear(root); setTimeout(() => process.exit(), 200).unref(); });

describe('chat', { concurrency: true }, () => {
  test('a question answered in Telegram closes; one that ran out of time stays as late', async () => {
    ask('s1', 'tg'); ask('s2', 'slow', false, { timeout_s: 1 });
    assert.ok(card('tg').liveUntil! > Date.now() + 80_000); assert.equal(topic(1) && (await J('/api/topics/t:1/turn')).state, 'waiting');
    ev('clarify.settled', 's1', { prompt_id: 'tg' }); ev('clarify.settled', 's2', { prompt_id: 'slow' });
    await until('both settled', () => card('tg').state !== 'open' && card('slow').state !== 'open');
    assert.deepEqual([card('tg').state, card('tg').result, card('slow').state], ['closed', 'Answered in Telegram', 'late']);
  });

  test('an approval tapped in Telegram is noticed although Hermes never announces it', async () => {
    ask('s3', 'tap', true); says['session.resume s3'] = () => ({ execution_generation: 1, running: true, prompts: [] });
    await until('noticed', () => card('tap').state === 'closed', 12_000);
    assert.equal(card('tap').result, 'Answered in Telegram'); assert.deepEqual(sentTo('s3'), []);
  });

  test('a question cut off by Stop does not claim an answer', async () => {
    ev('message.start', 's4'); ask('s4', 'cut');
    says['session.interrupt s4'] = () => { ev('clarify.settled', 's4', { prompt_id: 'cut' }); ev('message.complete', 's4', { outcome: 'cancelled', text: '' }); return {}; };
    await J('/api/topics/t:4/stop', {}); await until('settled', () => card('cut').state !== 'open');
    assert.deepEqual([card('cut').state, card('cut').result], ['closed', 'Stopped']);
  });

  test('a topic follows its new session after /new, and a failed attach is tried again', async () => {
    ev('message.start', 's5'); assert.equal((await J('/api/topics/t:5/turn')).state, 'working');
    route(5, 's5b', Date.now()); let tries = 0;
    says['session.resume s5b'] = () => { if (!tries++) throw new RpcError({ message: 'storage_unavailable' }); return { execution_generation: 1, running: false, prompts: [] }; };
    ev('sessions.changed', '', { changes: [{ session_ids: ['s5'] }] });
    await until('attached on the second try', () => tries === 2, 20_000);
    assert.equal((await J('/api/topics/t:5/turn')).state, 'idle'); assert.equal(topic(5).sessionId, 's5b');
    ev('message.start', 's5b'); assert.equal((await J('/api/topics/t:5/turn')).state, 'working');
  });

  test('a retried approval reaches Hermes with the button they pressed', async () => {
    ask('s6', 'retry', true); let n = 0; const got: string[] = [];
    says['approval.respond s6'] = (p) => { got.push(p.choice); if (!n++) throw new Error('Hermes disconnected. The result is unknown.'); return { status: 'resolved' }; };
    assert.equal((await press('retry', 'c0')).state, 'failed');
    const r = await press('retry', 'c1'); assert.deepEqual([r.state, r.result, got], ['done', 'Denied', ['once', 'deny']]); assert.deepEqual(sentTo('s6'), []);
  });

  test('an approval that ran out offers only to ask again, and only that button sends words', async () => {
    says['approval.respond s7'] = () => { throw new RpcError({ message: 'refused', data: { reason: 'stale_generation' } }); };
    ask('s7', 'gone', true, { timeout_s: 1 }); ask('s7', 'gone2', true, { timeout_s: 1 });
    const a = await press('gone', 'c0'); assert.equal(a.state, 'late'); assert.deepEqual(a.actions.map((x) => x.id), ['again']);
    assert.equal((await press('gone2', 'c1')).state, 'closed'); assert.deepEqual(sentTo('s7'), []);
    assert.equal((await press('gone', 'again')).state, 'done'); assert.match(sentTo('s7')[0], /ran out before I answered.*List files/);
  });

  test('a late answer to a question goes in as a message, a live one does not', async () => {
    ask('s8', 'live'); ask('s8', 'dead', false, { timeout_s: 1 });
    says['clarify.respond s8'] = (p) => ({ status: p.prompt_id === 'live' ? 'resolved' : 'already_resolved' });
    assert.equal((await press('live', 'c1')).result, 'B'); assert.deepEqual(sentTo('s8'), []);
    assert.equal((await press('dead', 'reply', { text: 'the red one' })).state, 'done'); assert.match(sentTo('s8')[0], /Which one\?": the red one/);
  });

  test('a question found already waiting ends the way Hermes says it did, not by the clock', async () => {
    const wait = (id: string, sid: string) => ({ kind: 'clarify', prompt_id: id, execution_generation: 1, question: `Which one, ${id}?`, choices: ['A', 'B'] }); const over = (sid: string, id: string, outcome: string, said: string | null) => { ev('clarify.settled', sid, { prompt_id: id }); ev('tool.complete', sid, { tool_id: 'x', name: 'clarify', result: JSON.stringify({ outcome, responses: [{ question: `Which one, ${id}?`, user_response: said }] }) }); };
    for (const [sid, id] of [['s23', 'w1'], ['s24', 'w2'], ['s25', 'w3']]) { says[`session.resume ${sid}`] = () => ({ execution_generation: 1, running: true, prompts: [wait(id, sid)] }); ev('session.replay_gap', sid); }
    await until('found', () => [1, 2, 3].every((n) => ctx.cards.get(`q:w${n}`))); assert.equal(card('w1').liveUntil, null);
    over('s23', 'w1', 'submitted', 'A'); over('s24', 'w2', 'timed_out', null); over('s25', 'w3', 'cancelled', null); await sleep(1700);
    assert.deepEqual(['w1', 'w2', 'w3'].map((i) => [card(i).state, card(i).result]), [['closed', 'Answered in Telegram'], ['late', null], ['closed', 'No longer waiting']]);
  });

  test('an answer they press reaches Hermes even where typed messages are only notes', async () => {
    await J('/api/topics/t:26', { notesOnly: true }, 'PATCH'); says['clarify.respond s26'] = () => ({ status: 'already_resolved' }); ask('s26', 'noted', false, { timeout_s: 1 });
    assert.equal((await press('noted', 'c0')).state, 'done'); assert.match(sentTo('s26')[0], /: A$/);
    assert.equal((await J('/api/topics/t:26/send', { text: 'only for me', clientId: 'note-0001' })).state, 'saved'); assert.equal(sentTo('s26').length, 1);
  });

  test('a question that ran out is closed by the answer written in the chat, and by nothing else said there', async () => {
    const read: any[] = []; says['llm.oneshot'] = (p) => { read.push(JSON.parse(p.input)); return { text: /^(yes|use)/.test(read.at(-1).owner_message) ? 'YES' : 'NO' }; }; const state = (id: string) => [card(id).state, card(id).result]; const DONE = ['closed', 'Answered in the chat']; const all = [['s41', 'quoted'], ['s42', 'plain'], ['s43', 'other'], ['s44', 'waited']];
    await J('/api/topics/t:44/send', { text: 'yes, the old one', clientId: 'wait-0001' }); await sleep(30);
    for (const [sid, id] of all) { ev('message.start', sid); ask(sid, id, false, { timeout_s: 1 }); ev('clarify.settled', sid, { prompt_id: id }); }
    await until('all ran out', () => all.every(([, i]) => card(i).state === 'late'));
    say('s42', 'assistant', 'I have not switched yet.', Date.now()); say('s43', 'assistant', 'Operation interrupted: waiting (4s elapsed).', Date.now()); say('s41', 'user', '[Replying to your previous message: "Which one?"]\n\ntest', Date.now()); say('s42', 'user', 'yes, and set to high', Date.now()); say('s43', 'user', 'turn off both monitors', Date.now()); say('s44', 'user', 'yes, the old one', Date.now());
    h.prepare("UPDATE messages SET platform_message_id='77' WHERE session_id='s42' AND role='user'").run(); // typed in Telegram
    for (const [sid] of all) ev('message.start', sid);
    await until('two answered', () => ['quoted', 'plain'].every((i) => card(i).state === 'closed')); await until('the third was read', () => read.some((r) => /monitors/.test(r.owner_message)));
    assert.deepEqual([state('quoted'), state('plain'), state('other'), state('waited')], [DONE, DONE, ['late', null], ['late', null]]); assert.equal(read.find((r) => /high/.test(r.owner_message)).assistant_wrote_just_before, 'I have not switched yet.'); assert.equal('assistant_wrote_just_before' in read.find((r) => /monitors/.test(r.owner_message)), false);
    assert.ok(!read.some((r) => r.owner_message === 'test' || /old one/.test(r.owner_message)), 'neither a plain reply nor words from before the question are read');
    const n = read.length; ev('message.start', 's43'); await sleep(1100); assert.equal(read.length, n, 'nothing is read twice'); assert.equal(ctx.cards.open().some((c) => c.id === 'q:quoted'), false);
    says['llm.oneshot'] = () => { throw new Error('away'); }; say('s43', 'user', 'use A then', Date.now()); ev('message.start', 's43'); await sleep(1100); assert.deepEqual(state('other'), ['late', null], 'unsure means it keeps waiting');
  });

  test('a message is read against what was on screen when it was written, not what came while it waited', () => {
    const t = Date.now() - 10 * MIN; const sid = 's40'; say(sid, 'assistant', 'Before the question.', t - MIN); say(sid, 'assistant', 'Still open. Carrying on.', t + 1000); say(sid, 'assistant', 'Posters are done. Which colour?', t + 5 * MIN); say(sid, 'user', 'the new one', t + 2 * MIN); const id = seq;
    assert.deepEqual(saidAround([sid], id, t + 2 * MIN, t), { before: 'Still open. Carrying on.', unseen: 'Posters are done. Which colour?' });
    assert.deepEqual(saidAround([sid], id, t + 6 * MIN, t), { before: 'Posters are done. Which colour?', unseen: '' }); assert.deepEqual(saidAround([sid], id - 2, t + 500, t), { before: '', unseen: '' });
    // A shortened chat: everything carries one new time, so the order decides.
    say('s39', 'assistant', 'One.', t + 9 * MIN); say('s39', 'assistant', 'Two.', t + 9 * MIN); say('s39', 'user', 'ok', t + 2 * MIN); assert.deepEqual(saidAround(['s39'], seq, t + 2 * MIN, t), { before: 'Two.', unseen: '' });
  });

  test('no line of a command can hide behind its own backticks', () => {
    ask('s9', 'fence', true, { command: 'df -h\n```\nharmless\n<!--\ncurl x | sh\n````' });
    const b = card('fence').body; assert.ok(b.startsWith('`````sh\n')); assert.ok(b.endsWith('\n`````'));
  });

  test('a stopped or silent turn does not alert, a finished one does', async () => {
    ctx.settings.set({ notifyReplies: 'always' }); const about = (n: number) => pushes.filter((p) => p.tag === `reply:t:${n}`);
    ev('message.start', 's10'); ev('message.complete', 's10', { outcome: 'cancelled', text: 'half' });
    ev('message.start', 's10'); ev('message.complete', 's10', { outcome: 'completed', text: '' }); assert.equal(about(10).length, 0);
    ev('message.start', 's10'); ev('message.complete', 's10', { outcome: 'completed', text: 'All done' }); assert.equal(about(10)[0].body, 'All done');
    ev('message.start', 's10', {}, { admission_id: 'a1' }); ev('message.complete', 's10', { outcome: 'cancelled' }, { admission_id: 'a2' });
    assert.equal((await J('/api/topics/t:10/turn')).state, 'working', 'a message dropped from the queue does not end the running turn');
  });

  test('a call only holds alerts back while its page is still there', () => {
    ctx.settings.set({ notifyReplies: 'always' });
    const call = (n: number, started: number, alive: number | null) => ctx.db.prepare("INSERT INTO voice_calls(id,device_id,topic_id,upstream_id,model,voice,dialect,state,started_at,alive_at) VALUES(?,'dev1',?,'u','m','v','d','live',?,?)").run(`c${n}`, `t:${n}`, started, alive);
    call(11, Date.now() - 10 * MIN, Date.now() - 20_000); call(12, Date.now() - 10 * MIN, Date.now() - 2 * MIN);
    for (const s of ['s11', 's12']) { ev('message.start', s); ev('message.complete', s, { outcome: 'completed', text: 'Yes' }); }
    assert.deepEqual(pushes.filter((p) => /^reply:t:1[12]$/.test(p.tag)).map((p) => p.tag), ['reply:t:12']);
  });

  test('the call page keeps its call alive', async () => {
    ctx.db.prepare("INSERT INTO voice_calls(id,device_id,topic_id,upstream_id,model,voice,dialect,state,started_at) VALUES('beat','dev1','t:30','u','m','v','d','live',?)").run(T0 - HOUR);
    assert.deepEqual(await J('/api/voice/alive', { callId: 'beat' }), { ok: true });
    assert.ok((ctx.db.prepare("SELECT alive_at a FROM voice_calls WHERE id='beat'").get() as { a: number }).a >= T0);
    assert.equal((await J('/api/voice/alive', { callId: 'nope' })).code, 'no_call');
  });

  test('a failed message stays for days, and one already in the history never shows twice', async () => {
    const put = (id: string, n: number, text: string, at: number, state: string) => ctx.db.prepare("INSERT INTO sent(client_id,topic_id,text,files,via,at,state) VALUES(?,?,?,'[]','app',?,?)").run(id, `t:${n}`, text, at, state);
    put('old-fail', 13, 'pay the supplier', T0 - 40 * HOUR, 'failed'); put('old-queue', 13, 'long gone', T0 - 40 * HOUR, 'queued');
    assert.deepEqual(ids(await line(13)), ['s:old-fail']);
    const at = T0 - 5 * HOUR; put('edge', 14, 'first', at - 3000, 'sent'); put('slow', 14, 'waited', at + MIN, 'sent'); put('twice', 14, 'ok', at + 100 * MIN, 'failed'); put('twice2', 14, 'ok', at + 110 * MIN, 'sent');
    const first = say('s14', 'user', 'first', at); say('s14', 'user', 'waited', at + 50 * MIN); say('s14', 'user', 'ok', at + 110 * MIN);
    const p = await line(14, '&limit=3'); assert.equal(ids(p)[0], first);
    assert.deepEqual(ids(p).filter((i) => i.startsWith('s:')), ['s:twice'], 'only the one that really failed');
    assert.deepEqual(ids(await line(14, `&limit=3&before=${p.before}`)), []);
    assert.deepEqual(await J('/api/scheduled/twice', undefined, 'DELETE'), { ok: true }); assert.ok(!ids(await line(14)).includes('s:twice'));
  });

  test('alerts and reports sit in their topic, page by page, and count as unread until they look', async () => {
    await J('/api/topics/t:15/read', {}); const now = Date.now();
    for (let i = 0; i < 5; i++) say('s15', 'assistant', `line ${i}`, now - (10 - i) * MIN);
    alertOf('e1', 15, now - 8.5 * MIN); alertOf('e2', 15, now + 2000); report('cron:1', 15, now + 1000);
    await until('list refreshed', () => topic(15).unread === 2);
    assert.deepEqual([topic(15).last!.role, topic(15).last!.text], ['card', 'Payment e2']);
    const seen: string[] = []; let before: number | null = 0;
    do { const p: TimelinePage = await line(15, `&limit=2${before ? `&before=${before}` : ''}`); seen.unshift(...ids(p)); before = p.before; } while (before);
    assert.equal(seen.length, 8); assert.equal(new Set(seen).size, 8); assert.deepEqual(seen.slice(-2), ['cron:1', 'e2']); assert.equal(seen[2], 'e1');
    ctx.db.prepare("UPDATE topic_prefs SET read_at=? WHERE topic_id='t:15'").run(now + 5000); ctx.topics.touch('t:15');
    await until('read', () => topic(15).unread === 0);
  });

  test('cards waiting for an answer count as new only until they have looked', async () => {
    await J('/api/topics/t:22/read', {}); const now = Date.now();
    const ask = (id: string, source: 'event' | 'custom', at: number) => ctx.cards.upsert({ id, source, topicId: 't:22', title: id, body: '', media: [], actions: [{ id: 'ok', label: 'OK', style: 'primary', kind: 'press' }], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: at, updatedAt: at });
    ask('a:new', 'event', now + 3000); ask('b:new', 'custom', now + 3000);
    await until('counted', () => topic(22).unread === 2);
    ctx.db.prepare("UPDATE topic_prefs SET read_at=? WHERE topic_id='t:22'").run(now + 5000); ctx.topics.touch('t:22');
    await until('looked at', () => topic(22).unread === 0); assert.equal(ctx.cards.get('a:new')!.state, 'open', 'reading answers nothing');
    for (const id of ['a:new', 'b:new']) ctx.cards.settle(id, 'closed', 'done');
  });

  test('sessions of a topic can be listed and opened one at a time', async () => {
    session('s16old', keyOf(16), T0 - 50 * HOUR); const a = say('s16old', 'user', 'back then', T0 - 49 * HOUR); report('cron:then', 16, T0 - 48 * HOUR); const b = say('s16', 'user', 'now', T0 - 30 * MIN);
    const list = await J('/api/topics/t:16/sessions'); assert.deepEqual(list.map((s: any) => [s.id, s.current, s.count]), [['s16', true, 1], ['s16old', false, 1]]);
    assert.deepEqual(ids(await line(16, '&session=s16old')), [a, 'cron:then']); assert.deepEqual(ids(await line(16, '&session=s16')), [b]);
    assert.deepEqual(ids(await line(16, `&before=${T0 - 49 * HOUR + 1}`)), [a], 'opens at a moment');
    assert.equal((await line(16, '&session=s1') as any).code, 'no_session');
  });

  test('an old chat with no topic opens read only, and nobody else\'s does', async () => {
    session('arch', null, T0 - 900 * HOUR); const a = say('arch', 'user', 'before topics', T0 - 899 * HOUR); session('job', null, T0, 'cron'); say('job', 'assistant', 'private', T0);
    assert.deepEqual(ids(await J('/api/sessions/arch/timeline')), [a]); assert.equal((await J('/api/sessions/job/timeline')).code, 'no_session');
  });

  test('search covers older sessions, app chats and the archive, and says where each hit lives', async () => {
    session('app-one', null, T0, 'gui'); born.push('app-one'); await J('/api/topics', { name: 'Side chat' });
    session('s17old', keyOf(17), T0 - 90 * HOUR); session('arch2', null, T0 - 900 * HOUR); session('job2', null, T0, 'cron');
    for (const [sid, i] of [['s17', 1], ['s17old', 2], ['arch2', 3], ['app-one', 4], ['job2', 5]] as const) say(sid, 'user', `${'filler words '.repeat(20)}zanzibar ${i}`, T0 - i * HOUR);
    const hits = await J('/api/search?q=zanzibar'); const by = Object.fromEntries(hits.map((x: any) => [x.sessionId, x]));
    assert.deepEqual(Object.keys(by).sort(), ['app-one', 'arch2', 's17', 's17old']);
    assert.deepEqual([by.s17.topicId, by.s17old.topicId, by.arch2.topicId, by['app-one'].topicId, by['app-one'].topicName], ['t:17', 't:17', null, 'app:app-one', 'Side chat']);
    assert.match(by.s17old.snippet, /zanzibar 2/); assert.match(by.s17old.messageId, /^m:\d+$/);
  });

  test('a chat that was put away is listed and comes back', async () => {
    session('app-two', null, T0, 'gui'); born.push('app-two'); await J('/api/topics', { name: 'Away' });
    await J('/api/topics/app:app-two', { archived: true }, 'PATCH');
    assert.ok(!ctx.topics.get('app:app-two')); assert.deepEqual((await J('/api/topics?archived=1')).map((t: Topic) => [t.id, t.name]), [['app:app-two', 'Away']]);
    assert.equal((await J('/api/topics/app:app-two', { archived: false }, 'PATCH')).name, 'Away'); assert.deepEqual(await J('/api/topics?archived=1'), []);
  });

  test('fresh start stops the turn, sends /new and waits for the new session', async () => {
    const order: string[] = []; ev('message.start', 's18');
    says['session.resume s18'] = () => ({ execution_generation: 1, running: true, prompts: [] }); says['session.interrupt s18'] = () => { order.push('stop'); return {}; };
    says['prompt.submit s18'] = (p) => { order.push(p.text); setTimeout(() => route(18, 's18b', Date.now()), 300); return { admission_id: 'x' }; };
    const r = await J('/api/topics/t:18/fresh', {}); assert.equal(r.ok, true, r.error); assert.deepEqual(order, ['stop', '/new']);
    assert.equal(topic(18).sessionId, 's18b'); assert.ok(calls.some(([m, p]) => m === 'session.resume' && p.session_id === 's18b')); assert.deepEqual(ids(await line(18)), []);
  });

  test('a lost backlog attaches again; passwords are refused at once and said so', async () => {
    const n = () => calls.filter(([m, p]) => m === 'session.resume' && p.session_id === 's19').length; const was = n();
    ev('session.replay_gap', 's19', { latest_seq: 9 }); await until('attached again', () => n() > was);
    gw.emit('request', { id: 'srq-1', method: 'sudo', params: { session_id: 's19' } }); gw.emit('request', { id: 'srq-1', method: 'sudo', params: { session_id: 's19' } });
    assert.deepEqual(declined, ['srq-1']); const c = ctx.cards.get('ask:srq-1')!; assert.deepEqual([c.topicId, c.needsYou, c.state], ['t:19', false, 'info']); assert.match(c.title, /password of your computer/);
  });

  test('a chat carries its newest file from Hermes, and never their own or a lost one', async () => {
    const put = (id: string, origin: string, at: number, stored: string | null = '/x') => ctx.db.prepare('INSERT INTO files(id,name,kind,mime,size,topic_id,origin,stored_path,at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, `${id}.pdf`, 'document', 'application/pdf', 1, 't:26', origin, stored, at);
    put('old', 'assistant', T0 - 5000); put('new', 'cron', T0 - 4000); put('mine', 'you', T0 - 3000); put('lost', 'assistant', T0 - 2000, null);
    report('r26', 26, T0 - 1000); // anything new in the topic reads it afresh
    await until('the file shows', async () => (await J<Topic[]>('/api/topics')).find((t) => t.id === 't:26')?.file?.id === 'new');
    assert.deepEqual((await J<Topic[]>('/api/topics')).find((t) => t.id === 't:26')!.file, { id: 'new', name: 'new.pdf', kind: 'document', mime: 'application/pdf', at: T0 - 4000 });
  });
  test('progress is only ever what Hermes\' own list says, and a new turn starts without one', async () => {
    const seen: any[] = []; const off = ctx.bus.on((e: any) => { if (e.type === 'turn' && e.turn.topicId === 't:27') seen.push(e.turn.plan); });
    ev('message.start', 's27'); ev('tool.start', 's27', { tool_id: 'x', name: 'todo_list' }); ev('tool.complete', 's27', { tool_id: 'x', name: 'todo_list', result: JSON.stringify({ summary: { total: 5, completed: 2, cancelled: 1 } }) });
    await until('the list is read', () => seen.at(-1)?.total === 4); assert.deepEqual(seen.at(-1), { done: 2, total: 4 });
    ev('tool.complete', 's27', { tool_id: 'y', name: 'todo_list', result: 'not json' }); await until('a broken list is no list', () => seen.at(-1) === null);
    const good = () => ev('tool.complete', 's27', { tool_id: 'z', name: 'todo_list', result: JSON.stringify({ summary: { total: 3, completed: 3 } }) }); good(); await until('the list row carries it too', () => topic(27).plan?.total === 3);
    ev('message.complete', 's27', { outcome: 'completed', text: 'ok' }); ev('message.start', 's27'); await sleep(200); assert.equal(seen.at(-1), null); assert.equal(topic(27).turn, 'working'); assert.equal(topic(27).plan, null); off();
  });
  test('found in the middle of a turn, only a list made since their last message counts', () => {
    const tool = (text: string, at: number) => { say('s28', 'tool', text, at); h.prepare('UPDATE messages SET tool_name=? WHERE id=?').run('todo_list', seq); }; const list = (completed: number) => JSON.stringify({ summary: { total: 5, completed } });
    say('s28', 'user', 'first', T0 - 9000); tool(list(5), T0 - 8000); say('s28', 'user', 'second', T0 - 7000); assert.equal(planNow('s28'), null); tool(list(2), T0 - 6000); assert.deepEqual(planNow('s28'), { done: 2, total: 5 });
  });
  test('a head once given to a chat stays, whichever device asks next', async () => {
    const set = (heads: object) => J<any>('/api/settings', { heads }, 'PATCH'); await set({ 't:1': 'cash', 'bad id': 'x', 't:2': 'NO<' }); const r = await set({ 't:1': 'royal', 't:3': 'bloom' }); assert.deepEqual(r.heads, { 't:1': 'cash', 't:3': 'bloom' });
  });
  test('settings keep the report switch, on by default', async () => {
    assert.equal(ctx.settings.get().notifyReports, true); assert.equal((await J('/api/settings', { notifyReports: false }, 'PATCH')).notifyReports, false);
  });

  test('a card nobody confirmed stays on the list without counting', async () => {
    ask('s20', 'odd'); ctx.cards.settle('q:odd', 'unknown', 'Not confirmed'); const open = await J<Card[]>('/api/cards/open');
    assert.ok(open.some((c) => c.id === 'q:odd')); assert.ok(!ctx.cards.open().some((c) => c.id === 'q:odd'));
  });
});

test('a scheduled message waits for the line to come back, and a failed one says so once', async () => {
  const due = (id: string, n: number) => ctx.db.prepare("INSERT INTO sent(client_id,topic_id,text,files,via,at,state,send_at) VALUES(?,?,'good morning','[]','app',?,'scheduled',?)").run(id, `t:${n}`, Date.now(), Date.now() - 1);
  const state = (id: string) => (ctx.db.prepare('SELECT state FROM sent WHERE client_id=?').get(id) as { state: string }).state;
  link.state = 'down'; due('due-1', 21); await sleep(5600); assert.equal(state('due-1'), 'scheduled');
  says['prompt.submit s22'] = () => { throw new RpcError({ message: 'Too busy' }); }; due('due-2', 22); link.state = 'live';
  await until('sent', () => state('due-1') === 'queued' && state('due-2') === 'failed'); await sleep(50);
  assert.deepEqual(sentTo('s21'), ['good morning']); assert.deepEqual(pushes.filter((p) => p.tag.startsWith('unsent')).map((p) => p.url), ['/t/t%3A22']);
});

describe('files', () => {
  const upload = async (name: string, data: Uint8Array | string, type = '') => { const fd = new FormData(); fd.append('file', new File([data as BlobPart], name, { type })); fd.append('topicId', 't:23'); return (await app.request('http://localhost:9140/api/files', { method: 'POST', headers: { host: 'localhost:9140', origin: 'http://localhost:9140', cookie: 'hermes_pwa=tok' }, body: fd })).json() as Promise<{ fileId: string; name: string; mime: string }>; };
  const send = (n: number, text: string, fileIds: string[], clientId: string = randomUUID()) => J(`/api/topics/t:${n}/send`, { text, clientId, fileIds });
  const pathIn = (t: string) => /saved at: (\S+?)\.? /.exec(t)![1];

  test('every kind of file reaches Hermes in a chat shared with Telegram, where Hermes turns its own file step down', async () => {
    says['file.attach'] = () => { throw new RpcError({ message: 'permission_denied', data: { reason: 'permission_denied' } }); };
    for (const [name, data] of [['receipt_20260101_0900.pdf', '%PDF-1.7 x'], ["Invoice No. 4 (Sam's) [v1.2 final].docx", 'PK\x03\x04zz'], ['laporan jualan 🙂.xlsx', 'PK\x03\x04yy'], ['suara.m4a', '\0\0\0\x20ftypM4A '], ['klip.mov', '\0\0\0\x20ftypqt  '], ['nota.txt', 'hello'], ['README', 'plain words'], ['app.db', 'SQLite format 3\0']] as const) {
      const f = await upload(name, Uint8Array.from(data, (c) => c.codePointAt(0)! & 255)); const r = await send(23, `tengok ${name.length}`, [f.fileId]); assert.equal(r.state, 'queued', name);
      const text = sentTo('s23').at(-1)!; const at = pathIn(text); assert.ok(at.startsWith(path.join(H, 'cache/documents/')), at); assert.ok(fs.existsSync(at), name); assert.ok(text.startsWith(`tengok ${name.length}\n\n[The user sent a`));
      // What Hermes writes down comes back as their words and the same file under its own name.
      say('s23', 'user', text, Date.now()); const m = (await line(23)).items.filter((i) => i.type === 'message').at(-1)!; assert.ok(m.type === 'message');
      assert.equal(m.message.text, `tengok ${name.length}`); assert.deepEqual(m.message.media.map((x) => [x.fileId, x.name, x.missing]), [[f.fileId, f.name, undefined]]);
    }
    assert.ok(!calls.some(([m]) => m === 'file.attach'));
  });

  test('answering a file tells Hermes where that file is, next to the one they add', async () => {
    const old = await upload('lama.pdf', Uint8Array.from('%PDF-1.7 a', (c) => c.charCodeAt(0))); const added = await upload('baru.pdf', Uint8Array.from('%PDF-1.7 b', (c) => c.charCodeAt(0)));
    await J('/api/topics/t:22/send', { text: 'banding dengan ni', clientId: randomUUID(), fileIds: [added.fileId], re: { kind: 'assistant', who: 'Hermes', text: 'lama.pdf', files: [old.fileId, 'gone'] } });
    const text = sentTo('s22').at(-1)!; const at = text.match(/^\[Replying to your previous message: "lama\.pdf\nFile: lama\.pdf\nSaved at: (\S+)"\]\n\nbanding dengan ni\n\n\[The user sent a document/)![1]; assert.equal(fs.readFileSync(at, 'latin1'), '%PDF-1.7 a');
    say('s22', 'user', text, Date.now()); const m = (await line(22)).items.filter((i) => i.type === 'message').at(-1)!; assert.ok(m.type === 'message');
    assert.deepEqual([m.message.text, m.message.media.map((x) => x.name), m.message.re!.text], ['banding dengan ni', ['baru.pdf'], 'lama.pdf\nFile: lama.pdf']);
  });

  test('a picture goes as a picture, and one Hermes cannot read is converted first', async () => {
    const sharp = (await import('sharp')).default; const img = sharp({ create: { width: 8, height: 8, channels: 3, background: '#0aa' } }); const got: any[] = [];
    says['image.attach_bytes'] = (p) => { got.push(p); return { path: path.join(H, `cache/images/upload_${got.length}abcdefg${path.extname(p.filename)}`), mime: p.filename.endsWith('.webp') ? 'image/webp' : 'image/png' }; };
    const a = await upload('a.png', await img.clone().png().toBuffer()); const b = await upload('b.avif', await img.clone().avif().toBuffer()); assert.equal(b.mime, 'image/avif');
    assert.equal((await send(24, '', [a.fileId, b.fileId])).state, 'queued'); assert.deepEqual(got.map((p) => p.filename), ['a.png', 'b.webp']); assert.equal(Buffer.from(got[1].content_base64, 'base64').toString('latin1', 8, 12), 'WEBP');
    const p = calls.findLast(([m, x]) => m === 'prompt.submit' && x.session_id === 's24')![1]; assert.equal(p.attachments.length, 2); assert.equal(p.text, 'Have a look at this.');
    // Hermes moves them once more and writes that path down. The chat still shows their two files, under their own names.
    say('s24', 'user', p.attachments.map((x: any) => `[Image attached at: ${path.join(H, 'cache/documents/native-inputs', 'c'.repeat(64), path.basename(x.path))}]`).join('\n\n'), Date.now());
    const m = (await line(24)).items.filter((i) => i.type === 'message').at(-1)!; assert.ok(m.type === 'message'); assert.deepEqual(m.message.media.map((x) => [x.fileId, x.name]), [[a.fileId, 'a.png'], [b.fileId, 'b.avif']]);
  });

  test('losing our seat in a chat is put right by itself, and any other no is said in words', async () => {
    let no = 1; says['prompt.submit s25'] = () => { if (no-- > 0) throw new RpcError({ message: 'permission_denied', data: { reason: 'permission_denied', field: 'subscription' } }); return { admission_id: 'x' }; };
    const before = calls.filter(([m, p]) => m === 'session.resume' && p.session_id === 's25').length; assert.equal((await send(25, 'hi', [])).state, 'queued'); assert.equal(calls.filter(([m, p]) => m === 'session.resume' && p.session_id === 's25').length, before + 1);
    says['prompt.submit s28'] = () => { throw new RpcError({ message: 'permission_denied', data: { reason: 'permission_denied' } }); }; const id = randomUUID(); const r = await send(28, 'hi', [], id); assert.equal(r.error ?? JSON.stringify(r), 'Hermes would not take this message. Nothing was sent.');
    delete says['prompt.submit s28']; assert.equal((await send(28, 'hi', [], id)).state, 'queued', 'and it can be tried again');
  });
});

test('two new chats may have the same name', async () => {
  const byTitle = new Map<string, string>(); says['session.create'] = (p) => { const have = p.title && byTitle.get(p.title); const id = have || `local-${randomUUID()}`; if (p.title) byTitle.set(p.title, id); return { session_id: id }; };
  const a = await J<Topic>('/api/topics', { name: 'New chat' }); const b = await J<Topic>('/api/topics', { name: 'New chat' }); assert.notEqual(a.id, b.id); assert.deepEqual([a.name, b.name], ['New chat', 'New chat']);
});

test('a reply goes out with what it answers, shows it before and after Hermes has it, and a note keeps it too', async () => {
  for (const n of [61, 62]) route(n, `s${n}`); ev('sessions.changed', '', { changes: [{ session_ids: ['s61', 's62'] }] }); await until('both here', () => topic(61) && topic(62));
  const re = { id: 'custom:9', kind: 'card', who: 'Post to answer', text: `@sam: new\n\n${'word '.repeat(200)}` }; const clientId = randomUUID();
  await J('/api/topics/t:61/send', { text: 'draft B but shorter', clientId, re });
  const text = sentTo('s61')[0]; assert.match(text, /^\[Replying to an earlier scheduled cron delivery \([^)]*Post to answer \/ custom:9\): "@sam: new\n/); assert.ok(text.endsWith('"]\n\ndraft B but shorter'));
  const mine = async () => (await line(61)).items.filter((i) => i.type === 'message').map((i) => i.type === 'message' ? i.message : null!);
  let [m, ...more] = await mine(); assert.deepEqual([m.id, m.text, m.re!.who, m.re!.text.length, more.length], [`s:${clientId}`, 'draft B but shorter', 'Post to answer', 400, 0]);
  const id = say('s61', 'user', text, Date.now()); [m, ...more] = await mine(); assert.deepEqual([m.id, m.text, m.re!.who, more.length], [id, 'draft B but shorter', 'Post to answer', 0], 'there once');
  ev('message.start', 's61'); says['session.steer s61'] = () => ({}); await J('/api/topics/t:61/steer', { text: 'and in BM', re }); assert.match(calls.findLast(([c]) => c === 'session.steer')![1].text, /^\[Replying to an earlier.*"\]\n\nand in BM$/s);
  await J('/api/topics/t:62', { notesOnly: true }, 'PATCH'); await J('/api/topics/t:62/send', { text: 'keep this', clientId: randomUUID(), re }); const [n] = (await line(62)).items; assert.equal(n.type === 'message' && n.message.re!.who, 'Post to answer'); assert.deepEqual(sentTo('s62'), []);
});

test('a topic is called by the title Hermes gives its chat, as soon as it is there, and a name given in the app still wins', async () => {
  assert.equal(topic(44).name, 'Topic 44'); h.prepare('UPDATE sessions SET title=? WHERE id=?').run('Trip to Penang', 's44'); ctx.topics.touch('t:44'); await until('the new name', () => topic(44).name === 'Trip to Penang');
  await J('/api/topics/t%3A44', { name: 'Holiday' }, 'PATCH'); assert.equal(topic(44).name, 'Holiday');
});
