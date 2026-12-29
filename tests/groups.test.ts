import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import type { Card, GroupSetup, LiveTurn, Message, SearchHit, TimelinePage, Topic } from '../shared/types.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-groups-')); const H = path.join(root, 'hermes');
for (const b of ['ada', 'maya', 'idle']) fs.mkdirSync(path.join(H, 'profiles', b), { recursive: true });
Object.assign(process.env, { HERMES_HOME: H, HERMES_PWA_DATA: path.join(root, 'data'), HERMES_PWA_SOURCES: '0' }); console.error = () => {};
const main = new DatabaseSync(path.join(H, 'state.db')); main.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE sessions(id TEXT PRIMARY KEY, session_key TEXT, chat_id TEXT, source TEXT DEFAULT 'telegram', started_at REAL, title TEXT);
CREATE TABLE gateway_routing(scope TEXT DEFAULT '', session_key TEXT, entry_json TEXT, updated_at REAL, PRIMARY KEY(scope, session_key));
CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL, platform_message_id TEXT, _compressed_summary INTEGER DEFAULT 0, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_kind TEXT, display_order INTEGER, tool_name TEXT);
CREATE VIRTUAL TABLE messages_fts USING fts5(content);`);
const { build } = await import('../server/index.ts'); const { RpcError } = await import('../server/hermes/link.ts'); const G = await import('../server/groups.ts');

const no = (reason: string, message = reason, data = {}) => new RpcError({ code: 4001, message, data: { reason, ...data } });
/** Hermes' side of its group chats: one record per room, and bots that speak only when the test lets them. */
const room = new Map<string, any>(); const calls: { m: string; p: any }[] = []; const of = (m: string) => calls.filter((c) => c.m === `groups.${m}`).map((c) => c.p); let clock = 0; const METHODS = ['list', 'state', 'log', 'create', 'rename', 'members.update', 'context', 'send', 'stop', 'continue', 'retry', 'discard', 'approve', 'disband'].map((x) => `groups.${x}`);
let known = true; let driver = true; let sendError: Error | null = null; let stops = 0;
class Line extends EventEmitter {
  state = 'connecting'; kind: string; constructor(kind: string) { super(); this.kind = kind; }
  start() { setTimeout(() => { this.state = 'live'; this.emit('up'); }, 5); } stop() { this.state = 'down'; } decline() {} async ready() {}
  async rpc(m: string, p: any = {}): Promise<any> {
    if (this.kind !== 'rooms') { if (m === 'profiles.list') return { profiles: mates }; return {}; }
    calls.push({ m, p: structuredClone(p) }); if (!known) throw new RpcError({ code: -32601, message: 'unknown method', data: { reason: 'unknown_method' } });
    if (m === 'groups.capabilities') return { driver, seatable_profiles: ['default', 'ada', 'maya'], methods: METHODS };
    if (m === 'groups.list') return { rooms: [...room.values()].map(({ log, status, ...r }) => ({ ...r, latest_seq: log.length })), next_offset: null };
    if (m === 'groups.create') { if (!room.has(p.room_id)) room.set(p.room_id, { room_id: p.room_id, name: p.name, members: p.members, revision: 1, created_at: Date.now() / 1000, log: [], status: {} }); const { log, status, ...r } = room.get(p.room_id); return { room: r }; }
    const r = room.get(p.room_id); if (!r) throw no('invalid_params');
    if (m === 'groups.log') return { events: r.log.filter((e: any) => e.seq > p.since_seq).slice(0, 2), has_more: r.log.filter((e: any) => e.seq > p.since_seq).length > 2 };
    if (m === 'groups.state') { const { log, status, ...x } = r; return { room: { ...x, latest_seq: log.length }, driver_status: { running: true, max_continues: 5, member_activity: [], pending_actions: [], ...status } }; }
    if (m === 'groups.send') { if (sendError) { const e = sendError; sendError = null; throw e; } const id = G.eventOf(p.event_id); if (!r.log.some((e: any) => e.event_id === id)) put(p.room_id, 'message.user', p.payload, { kind: 'user', id: 'desktop' }, id); return { accepted: true }; }
    if (m === 'groups.rename') { r.name = p.name; r.revision++; put(p.room_id, 'room.renamed', { name: p.name }); return { room: r }; }
    if (m === 'groups.members.update') { if (p.expected_revision !== r.revision) throw no('room_membership_conflict'); const ever = r.log.filter((e: any) => e.kind === 'room.members_changed').flatMap((e: any) => e.payload.previous_members); if (p.members.some((x: any) => ever.some((o: any) => (o.member_id === x.member_id) !== (o.handle === x.handle)))) throw no('room_membership_identity'); const was = r.members; r.members = p.members; r.revision++; put(p.room_id, 'room.members_changed', { previous_members: was, members: p.members }); const { log, status, ...x } = r; return { room: x }; }
    if (m === 'groups.stop') { r.status = {}; put(p.room_id, 'room.stop_requested', { cancel_id: p.cancel_id }); return { cancelled: 1 }; }
    if (m === 'groups.continue') { put(p.room_id, 'room.continued', { discussion_event_id: p.discussion_event_id }); return {}; }
    if (m === 'groups.disband') { if (stops-- > 0) throw no('room_stop_pending'); room.delete(p.room_id); return { tombstone: {} }; }
    // What is offered for a lost answer is all that is allowed for it.
    if ((m === 'groups.retry' || m === 'groups.discard') && !r.status.pending_actions?.some((a: any) => `groups.${a.kind}` === m && a.task_id === p.task_id)) throw no('stale_generation');
    if (m === 'groups.approve' || m === 'groups.retry' || m === 'groups.discard') r.status = { ...r.status, pending_actions: [] };
    return {};
  }
}
const mates = [{ name: 'default', description: '' }, { name: 'ada', description: 'Ada - Writes offers' }, { name: 'maya', description: 'Maya Lim - Checks the wording' }, { name: 'idle', description: 'Idle One - Waits' }];
let line: Line; const dials: Line[] = [];
const put = (id: string, kind: string, payload: any, actor: any = { kind: 'gateway', id: 'g' }, event_id: string = randomUUID()) => { const r = room.get(id); r.log.push({ room_id: id, seq: r.log.length + 1, event_id, kind, payload, actor, created_at: (clock = Math.max(clock + 1, Date.now())) / 1000 }); return event_id; };
const tell = (id?: string) => line.emit('event', { type: 'groups.changed', session_id: '', payload: id ? { room_ids: [id] } : {} });
const { app, ctx, gw } = await build({ dbFile: ':memory:', connect: false, call: (b) => new Line(b) as any, rooms: () => { line = new Line('rooms'); dials.push(line); return line as any; } });
const hub = new Line('main'); Object.assign(gw as any, { rpc: hub.rpc.bind(hub), state: 'live' }); const pushes: any[] = []; (ctx.push as any).notify = async (n: any) => { pushes.push(n); return 1; };
ctx.db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,fresh_at) VALUES(?,?,?,?,?,?)').run('dev1', 'x', createHash('sha256').update('tok').digest('hex'), Date.now(), Date.now(), Date.now());
const J = async <T = any>(url: string, json?: unknown, method = json ? 'POST' : 'GET') => (await app.request(`http://localhost:9140${url}`, { method, headers: { host: 'localhost:9140', origin: 'http://localhost:9140', cookie: 'hermes_pwa=tok', 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined })).json() as Promise<T>;
const until = async (what: string, f: () => unknown, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) if (await f()) return; assert.fail(`never happened: ${what}`); };
after(() => { main.close(); fs.rmSync(root, { recursive: true, force: true }); setTimeout(() => process.exit(), 200).unref(); });
const t = (id: string) => ctx.topics.get(id) as Topic; const at = (id: string) => `/api/topics/${encodeURIComponent(id)}`; const turn = (id: string) => J<LiveTurn>(`${at(id)}/turn`);
const said = async (id: string) => (await J<TimelinePage>(`${at(id)}/timeline`)).items.filter((i) => i.type === 'message').map((i) => (i as { message: Message }).message);
const write = (id: string, text: string, more: object = {}) => J(`${at(id)}/send`, { text, clientId: randomUUID(), ...more });
const user = (id: string) => room.get(id).log.findLast((e: any) => e.kind === 'message.user' && !/^cron/.test(e.actor.id)).event_id as string;
const answer = (id: string, bot: string, text: string) => put(id, 'message.member', { member_id: bot, text, thread_id: 'main', discussion_event_id: user(id) }, { kind: 'member', id: `member:${bot}`, profile: bot });
const over = (id: string, status = 'settled') => { room.get(id).status = {}; put(id, 'room.activity', { status, discussion_event_id: user(id) }); tell(id); };
const works = (id: string, bot: string, tool?: string) => { room.get(id).status = { member_activity: [{ member_id: bot, status: 'running', tool }] }; tell(id); };
ctx.settings.set({ notifyReplies: 'always' }); gw.emit('up'); await until('the bots are known', () => t('bot:ada') && t('bot:maya')); await until('groups are known', async () => (await J<GroupSetup>('/api/groups')).ok);
let id = ''; let rid = '';

test('a group is made once, in Hermes, with a handle that an @ can hold', async () => {
  const s = await J<GroupSetup>('/api/groups'); assert.deepEqual(s.bots.map((b) => [b.id, b.name, b.can]), [['dm', 'Hermes', true], ['bot:ada', 'Ada', true], ['bot:maya', 'Maya Lim', true], ['bot:idle', 'Idle One', false]]);
  assert.equal((await J('/api/groups', { bots: ['ada'] })).code, 'few'); assert.equal((await J('/api/groups', { bots: ['ada', 'idle'] })).code, 'no_seat'); assert.equal((await J('/api/groups', { bots: ['ada', 'ghost'] })).code, 'no_bot');
  const want = { id: randomUUID(), bots: ['ada', 'maya'] }; const [a, b] = [await J<Topic>('/api/groups', want), await J<Topic>('/api/groups', want)]; assert.equal(a.id, b.id); assert.equal(room.size, 1); id = a.id; rid = want.id;
  assert.deepEqual([a.kind, a.name, a.group!.members], ['group', 'Ada and Maya Lim', [{ id: 'bot:ada', name: 'Ada', handle: 'Ada', paused: false }, { id: 'bot:maya', name: 'Maya Lim', handle: 'Maya-Lim', paused: false }]]);
  assert.match(of('context')[0].notes, /handle with a space or a comma/); assert.ok((await J<Topic[]>('/api/topics')).some((x) => x.id === id));
});

test('a message goes out under its own id, bots answer by name, and one alert says how it went', async () => {
  const clientId = randomUUID(); await J(`${at(id)}/send`, { text: '@maya lim: check this. And @ada.', clientId }); assert.deepEqual(of('send').at(-1), { room_id: rid, event_id: clientId, payload: { text: '@Maya-Lim, check this. And @Ada', thread_id: 'main' } });
  works(rid, 'ada', 'terminal'); await until('Ada is at it', async () => (await turn(id)).group?.who[0]?.doing); assert.deepEqual([(await turn(id)).state, (await turn(id)).group!.who], ['working', [{ id: 'bot:ada', name: 'Ada', doing: 'Running a command' }]]); await until('on the list', () => t(id).turn === 'working');
  answer(rid, 'ada', '@Maya-Lim , is `@Maya-Lim` right?'); answer(rid, 'maya', 'Yes'); over(rid); await until('it is over', async () => (await turn(id)).state === 'idle');
  const m = await said(id); assert.deepEqual(m.map((x) => [x.role, x.by?.id ?? null, x.text]), [['you', null, '@Maya Lim, check this. And @Ada'], ['assistant', 'bot:ada', '@Maya Lim , is `@Maya-Lim` right?'], ['assistant', 'bot:maya', 'Yes']]);
  assert.equal(pushes.length, 1); assert.deepEqual([pushes[0].title, pushes[0].body, pushes[0].url], ['Ada and Maya Lim: 2 replies', 'Maya Lim: Yes', `/t/${encodeURIComponent(id)}`]);
  await until('on the list', () => t(id).last?.text === 'Maya Lim: Yes' && t(id).unread === 2); await J(`${at(id)}/read`, {}); await until('read', () => t(id).unread === 0);
});

test('what is written while they work waits, goes out as one, and Stop sends it at once', async () => {
  await write(id, 'First'); works(rid, 'ada'); await until('busy', async () => (await turn(id)).group?.who.length); const n = of('send').length;
  await write(id, 'Second'); await write(id, 'Third'); await write(id, '@Ada alone'); assert.equal(of('send').length, n); assert.deepEqual((await said(id)).slice(-3).map((m) => [m.text, m.delivery]), [['Second', 'held'], ['Third', 'held'], ['@Ada alone', 'held']]);
  assert.deepEqual(await J(`${at(id)}/stop`, {}), { ok: true }); await until('the two go out together', () => of('send').length === n + 1); assert.equal(of('send').at(-1).payload.text, 'Second\n\nThird');
  answer(rid, 'maya', 'Ok'); over(rid); await until('then the last one', () => of('send').length === n + 2); assert.equal(of('send').at(-1).payload.text, '@Ada alone'); answer(rid, 'ada', 'Here'); over(rid); await until('quiet', async () => (await turn(id)).state === 'idle');
  const m = (await said(id)).slice(-6).map((x) => [x.role, x.text]); assert.deepEqual(m, [['you', 'First'], ['system', 'Stopped'], ['you', 'Second\n\nThird'], ['assistant', 'Ok'], ['you', '@Ada alone'], ['assistant', 'Here']]);
});

test('an answer to one bot reaches that bot only, and a name inside the quote calls nobody', async () => {
  await write(id, 'Why?', { re: { kind: 'assistant', who: 'Ada', by: 'bot:ada', text: 'Ask @Maya-Lim first' } }); const sent = of('send').at(-1).payload.text; assert.match(sent, /^\[Replying to Ada's message: "Ask @\u200bMaya-Lim first"\]\n\n@Ada Why\?$/); assert.deepEqual(G.called(sent, [{ handle: 'Ada' }, { handle: 'Maya-Lim' }]), ['Ada']);
  over(rid); await until('over', async () => (await turn(id)).state === 'idle'); const m = await said(id); const mine = m.findLast((x) => x.role === 'you')!; assert.deepEqual([mine.text, mine.re!.who, mine.re!.text], ['@Ada Why?', 'Ada', 'Ask @Maya Lim first']); assert.deepEqual([m.at(-1)!.role, m.at(-1)!.text], ['system', 'No one had anything to add']);
});

test('cut off at the most answers, they go on when asked', async () => {
  pushes.length = 0; await write(id, 'Argue'); answer(rid, 'ada', 'No'); over(rid, 'bounded'); await until('it can go on', async () => (await turn(id)).group?.rest); assert.match(pushes.at(-1).title, /paused$/);
  assert.deepEqual(await J(`${at(id)}/continue`, {}), { ok: true }); assert.equal(of('continue').at(-1).discussion_event_id, user(rid)); await until('not twice', async () => !(await turn(id)).group?.rest); answer(rid, 'maya', 'Yes'); over(rid); await until('over', async () => (await turn(id)).state === 'idle'); assert.equal(pushes.at(-1).body, 'Maya Lim: Yes'); assert.equal((await J(`${at(id)}/continue`, {})).code, 'nothing');
});

test('an approval is a card that only the right answer reaches', async () => {
  await write(id, 'Run it'); const ids = { member_id: 'ada', task_id: 'k1', execution_generation: 2, request_id: 'r1' }; room.get(rid).status = { member_activity: [{ member_id: 'ada', status: 'running' }], pending_actions: [{ kind: 'approval', ...ids, approval: { command: 'rm x', description: 'Removes x', choices: ['once', 'deny'] } }] }; tell(rid);
  await until('the card', () => ctx.cards.get('ga:r1')); const c = ctx.cards.get('ga:r1')!; assert.deepEqual([c.title, c.topicId, c.actions.map((a) => a.label)], ['Ada: Removes x', id, ['Allow once', 'Deny']]); await until('waiting', async () => (await turn(id)).state === 'waiting');
  assert.equal((await J<Card>('/api/cards/ga:r1/press', { actionId: 'c0' })).result, 'Allowed'); assert.deepEqual(of('approve').at(-1), { room_id: rid, ...ids, choice: 'once' });
  room.get(rid).status = { pending_actions: [{ kind: 'approval', ...ids, request_id: 'r2', approval: { command: 'ls' } }] }; tell(rid); await until('another', () => ctx.cards.get('ga:r2')); over(rid); await until('gone by itself', () => ctx.cards.get('ga:r2')!.state === 'closed'); assert.equal(ctx.cards.get('ga:r1')!.state, 'done');
});

test('an answer that got lost can be asked for again or left out, and a failed one says so', async () => {
  await write(id, 'Hm'); put(rid, 'turn.failed', { member_id: 'maya', error: 'model is down', discussion_event_id: user(rid) }); room.get(rid).status = { pending_actions: [{ kind: 'discard', member_id: 'ada', task_id: 'k9', execution_generation: 3 }] }; tell(rid); await until('stuck', async () => (await turn(id)).group?.stuck.length); assert.deepEqual((await turn(id)).group!.stuck, [{ task: 'k9', name: 'Ada', again: false, skip: true }]);
  assert.equal((await said(id)).at(-1)!.text, 'Maya Lim could not answer: model is down'); assert.equal((await J(`${at(id)}/again`, { task: 'k9' })).code, 'nothing'); assert.deepEqual(await J(`${at(id)}/again`, { task: 'k9', skip: true }), { ok: true }); assert.deepEqual(of('discard').at(-1), { room_id: rid, member_id: 'ada', task_id: 'k9', execution_generation: 3 }); assert.equal((await J(`${at(id)}/again`, { task: 'nope' })).code, 'nothing'); over(rid); await until('over', async () => (await turn(id)).state === 'idle');
});

const lost = (task: string) => { room.get(rid).status = { pending_actions: [{ kind: 'retry', member_id: 'ada', task_id: task, execution_generation: 1 }] }; tell(rid); }; const quiet = () => until('quiet', async () => (await turn(id)).state === 'idle');
test('too late to let go of a lost answer: a stop does it, asking again brings an alert, and the next message clears it', async () => {
  await write(id, 'One'); answer(rid, 'maya', 'Fine'); over(rid); await quiet(); lost('l1'); await until('stuck', async () => (await turn(id)).group?.stuck[0]?.task === 'l1'); assert.deepEqual((await turn(id)).group!.stuck, [{ task: 'l1', name: 'Ada', again: true, skip: true }]);
  const s = of('stop').length, d = of('discard').length; assert.deepEqual(await J(`${at(id)}/again`, { task: 'l1', skip: true }), { ok: true }); assert.deepEqual([of('stop').length, of('discard').length], [s + 1, d]); await until('gone', async () => !(await turn(id)).group!.stuck.length); assert.notEqual((await said(id)).at(-1)!.text, 'Stopped');
  await write(id, 'Two'); answer(rid, 'maya', 'Sure'); over(rid); await quiet(); lost('l2'); await until('stuck', async () => (await turn(id)).group?.stuck[0]?.task === 'l2'); const n = pushes.length; assert.deepEqual(await J(`${at(id)}/again`, { task: 'l2' }), { ok: true }); works(rid, 'ada'); await until('at it', async () => (await turn(id)).group?.who.length); assert.equal(pushes.length, n);
  room.get(rid).status = {}; answer(rid, 'ada', 'Late but here'); tell(rid); await until('an alert for it', () => pushes.length === n + 1); assert.equal(pushes.at(-1).body, 'Ada: Late but here'); assert.doesNotMatch(pushes.at(-1).title, /2 replies/);
  lost('l3'); await until('stuck', async () => (await turn(id)).group?.stuck[0]?.task === 'l3'); await write(id, 'Three'); assert.deepEqual(calls.filter((c) => /stop|send/.test(c.m)).slice(-2).map((c) => c.m), ['groups.stop', 'groups.send']); assert.equal((await turn(id)).group!.stuck.length, 0);
  await write(id, 'Waits'); answer(rid, 'maya', 'Hm'); lost('l4'); await new Promise((r) => setTimeout(r, 80)); assert.equal(of('send').at(-1).payload.text, 'Three'); over(rid); await until('out', () => of('send').at(-1).payload.text === 'Waits'); over(rid); await quiet();
});

test('a slow stop before a message does not let the next one through, and a lost answer is told of', async () => {
  lost('s1'); await until('stuck', async () => (await turn(id)).group?.stuck[0]?.task === 's1'); const real = line.rpc; line.rpc = async function (this: Line, m: string, p: any) { if (m === 'groups.stop') await new Promise((r) => setTimeout(r, 150)); return real.call(this, m, p); };
  const one = write(id, '@Ada do it'); await new Promise((r) => setTimeout(r, 40)); assert.equal((await write(id, 'And this')).state, 'held'); await one; line.rpc = real; assert.equal(of('send').at(-1).payload.text, '@Ada do it'); assert.deepEqual(await J(`/api/scheduled/${ctx.db.prepare("SELECT client_id c FROM sent WHERE state='held'").get()!.c}`, undefined, 'DELETE'), { ok: true });
  const n = pushes.length; put(rid, 'turn.deferred', { member_id: 'ada', task_id: 's2', discussion_event_id: user(rid) }); put(rid, 'room.activity', { status: 'settled', discussion_event_id: user(rid) }); lost('s2'); await until('told', () => pushes.length === n + 1); assert.match(pushes.at(-1).body, /^Ada got stuck and did not answer/); assert.match((await said(id)).at(-1)!.text, /got stuck/); await quiet();
});

test('asked again while they still talk, one alert at the end; and a paused talk keeps its way on', async () => {
  await write(id, 'Both of you'); room.get(rid).status = { pending_actions: [{ kind: 'retry', member_id: 'ada', task_id: 'prepare:1', execution_generation: 1 }] }; tell(rid); await until('stuck', async () => (await turn(id)).group?.stuck.length); assert.equal((await turn(id)).group!.stuck[0].skip, false); const n = pushes.length; await J(`${at(id)}/again`, { task: 'prepare:1' });
  answer(rid, 'ada', 'First'); tell(rid); await until('first', () => t(id).last?.text === 'Ada: First'); assert.equal(pushes.length, n); answer(rid, 'maya', 'Second'); over(rid); await until('one alert', () => pushes.length === n + 1); assert.equal(pushes.at(-1).body, 'Maya Lim: Second'); await quiet();
  await write(id, 'Argue again'); answer(rid, 'maya', 'No'); over(rid, 'bounded'); lost('p1'); await until('both', async () => { const g = (await turn(id)).group; return g?.rest && g.stuck.length; }); assert.equal((await turn(id)).group!.stuck[0].skip, false); assert.equal((await J(`${at(id)}/again`, { task: 'p1', skip: true })).code, 'nothing'); assert.deepEqual(await J(`${at(id)}/continue`, {}), { ok: true }); over(rid); await quiet();
});

test('each of the messages that went out as one is known to have gone, however often it is tried', async () => {
  await write(id, 'A'); works(rid, 'ada'); await until('busy', async () => (await turn(id)).group?.who.length); const [b, c] = [randomUUID(), randomUUID()]; await write(id, 'B', { clientId: b }); await write(id, 'C', { clientId: c }); ctx.db.prepare("UPDATE sent SET at=at-7*3600000 WHERE client_id=?").run(b); assert.ok((await said(id)).some((m) => m.clientId === b && m.delivery === 'held'));
  over(rid); await until('out', () => of('send').at(-1).payload.text === 'B\n\nC'); await until('in the record', async () => (await said(id)).some((m) => m.clientId === b && m.also?.includes(c))); const n = of('send').length; await write(id, 'C', { clientId: c }); assert.equal(of('send').length, n); assert.deepEqual(await J(`/api/scheduled/${c}`, undefined, 'DELETE'), { ok: false }); over(rid); await quiet();
});

test('a call that breaks after Hermes took the message is not a failure', async () => {
  const clientId = randomUUID(); const real = line.rpc; line.rpc = async function (this: Line, m: string, p: any) { const r = await real.call(this, m, p); if (m !== 'groups.send') return r; tell(rid); await until('read', () => ctx.db.prepare("SELECT 1 FROM sent WHERE client_id=? AND state='sent'").get(clientId)); throw new Error('Hermes took too long to answer'); };
  const r = await J(`${at(id)}/send`, { text: 'Slow', clientId }); line.rpc = real; assert.equal(r.code, undefined); assert.equal((await said(id)).filter((m) => m.text === 'Slow').length, 1); over(rid); await quiet();
});

test('a scheduled job that writes here is told of, and takes nothing from the talk', async () => {
  await write(id, 'Long one'); answer(rid, 'ada', 'So far'); over(rid, 'bounded'); await until('paused', async () => (await turn(id)).group?.rest); await J(`${at(id)}/read`, {}); await until('read', () => t(id).unread === 0); const n = pushes.length;
  const e = put(rid, 'message.user', { text: 'Daily numbers' }, { kind: 'user', id: 'cron:1', display_name: 'Numbers' }); put(rid, 'room.activity', { status: 'settled', discussion_event_id: e }); tell(rid); await until('unread', () => t(id).unread === 1); assert.deepEqual([pushes.length, pushes.at(-1).body], [n + 1, 'Numbers: Daily numbers']); assert.equal((await turn(id)).group!.rest, true); assert.equal((await said(id)).at(-1)!.text, 'Daily numbers');
  await J(`${at(id)}/continue`, {}); over(rid); await quiet();
});

test('a message for later waits for the line of the groups too', async () => {
  const clientId = randomUUID(); const state = () => (ctx.db.prepare('SELECT state FROM sent WHERE client_id=?').get(clientId) as { state: string } | undefined)?.state; line.state = 'connecting'; ctx.db.prepare("INSERT INTO sent(client_id,topic_id,text,at,state,send_at) VALUES(?,?,?,?,'scheduled',?)").run(clientId, id, 'Later', Date.now(), 1);
  await new Promise((r) => setTimeout(r, 5200)); assert.equal(state(), 'scheduled'); line.state = 'live'; await until('it goes', () => of('send').at(-1).payload.text === 'Later', 6000); over(rid); await quiet();
});

test('who is in it and its name change in Hermes, also when done somewhere else', async () => {
  const r = await J<Topic>(`${at(id)}/members`, { bots: ['default', 'ada'] }, 'PUT'); assert.deepEqual(r.group!.members.map((m) => m.id), ['bot:ada', 'dm']); await until('it says so', async () => (await said(id)).at(-1)!.text === 'Hermes joined, Maya Lim left');
  // An answer that never came would keep Hermes from changing anything.
  lost('m1'); await until('stuck', async () => (await turn(id)).group?.stuck.length); const real = line.rpc; let no2 = 2; line.rpc = async function (this: Line, m: string, p: any) { if (m === 'groups.members.update' && no2-- > 0) throw no('room_membership_busy'); return real.call(this, m, p); }; const s = of('stop').length; assert.equal((await J<Topic>(`${at(id)}/members`, { bots: ['default', 'maya'] }, 'PUT')).group!.members.length, 2); assert.equal(of('stop').length, s + 1); line.rpc = real; await J(`${at(id)}/members`, { bots: ['default', 'ada'] }, 'PUT');
  // Someone who left and has another name since comes back under the handle Hermes knows.
  mates[2].description = 'Maya - Checks the wording'; gw.emit('up'); await until('a new name', () => t('bot:maya').name === 'Maya'); const m = await J<Topic>(`${at(id)}/members`, { bots: ['default', 'ada', 'maya'] }, 'PUT'); assert.equal(m.group!.members.at(-1)!.handle, 'Maya-Lim'); await J(`${at(id)}/members`, { bots: ['default', 'ada'] }, 'PUT');
  assert.equal((await J<Topic>(at(id), { name: 'Work', pinned: true }, 'PATCH')).name, 'Work'); assert.equal(room.get(rid).name, 'Work'); room.get(rid).name = 'Elsewhere'; tell(); await until('renamed there', () => t(id).name === 'Elsewhere'); assert.ok(t(id).pinned);
  const all = mates.splice(1, 1); gw.emit('up'); await until('one is gone', () => t(id).group!.members.some((m) => m.gone)); mates.splice(1, 0, ...all); gw.emit('up'); await until('and back', () => !t(id).group!.members.some((m) => m.gone));
  room.set('desk:1', { room_id: 'desk:1', name: 'From Desktop', members: room.get(rid).members, revision: 1, created_at: 5, log: [], status: {} }); put('desk:1', 'message.user', { text: 'Hi', thread_id: 'x' }, { kind: 'user', id: 'desktop' }); tell('desk:1'); await until('a group made elsewhere shows', () => t('group:desk:1')?.last?.text === 'Hi'); room.delete('desk:1'); tell(); await until('and goes', () => !t('group:desk:1'));
});

test('a refused message says so, one that may have arrived is not lost, and files are turned away', async () => {
  sendError = no('invalid_params'); assert.equal((await write(id, 'No')).code, 'send_failed'); sendError = new Error('Hermes took too long to answer'); const clientId = randomUUID(); assert.equal((await J(`${at(id)}/send`, { text: 'Maybe', clientId })).code, 'send_unsure');
  put(rid, 'message.user', { text: 'Maybe' }, { kind: 'user', id: 'desktop' }, G.eventOf(clientId)); tell(rid); await until('found in the record', async () => (await said(id)).filter((m) => m.text === 'Maybe').length === 1 && !(await said(id)).some((m) => m.text === 'Maybe' && m.delivery)); over(rid); await until('over', async () => (await turn(id)).state === 'idle');
  assert.equal((await write(id, 'Look', { fileIds: ['f1'] })).code, 'no_files'); assert.equal((await J('/api/voice/session', { topicId: id, sdp: 'v=0 m=audio' })).code, 'group');
});

test('older messages come page by page, and search finds what was said', async () => {
  let before: number | null = Date.now() + 1e6; const all: string[] = []; do { const p: TimelinePage = await J(`${at(id)}/timeline?limit=4&before=${before}`); all.unshift(...p.items.flatMap((i) => (i.type === 'message' && i.message.id.startsWith('g:') ? [i.message.id] : []))); before = p.before; } while (before); assert.equal(new Set(all).size, all.length); assert.equal(all.length, ctx.db.prepare("SELECT count(*) n FROM group_log WHERE text<>''").get()!.n);
  const h = await J<SearchHit[]>('/api/search?q=third'); assert.deepEqual(h.map((x) => [x.topicId, x.role, x.topicName]), [[id, 'you', 'Elsewhere']]);
});

test('delete waits for the stop, takes everything along, and an old Hermes says what to do', async () => {
  stops = 1; assert.deepEqual(await J(at(id), undefined, 'DELETE'), { ok: true }); assert.equal(of('disband').length, 2); assert.equal(of('disband')[0].cancel_id, of('disband')[1].cancel_id); assert.equal(t(id), null); assert.equal(ctx.db.prepare('SELECT count(*) n FROM group_log').get()!.n, 0); assert.equal((await write(id, 'x')).code, 'no_topic');
  driver = false; assert.equal((await J<GroupSetup>('/api/groups')).why, 'off'); driver = true; assert.equal((await J<GroupSetup>('/api/groups')).ok, true);
  known = false; line.emit('up'); await until('too old', async () => (await J<GroupSetup>('/api/groups')).why === 'old'); assert.equal((await J('/api/groups', { bots: ['ada', 'maya'] })).error, 'Update Hermes to use groups'); known = true; const n = dials.length; gw.emit('up'); await until('asked again after a restart', async () => (await J<GroupSetup>('/api/groups')).ok); assert.equal(dials.length, n + 1);
});

test('a bot of someone else has no place in a group, and a group it is in stays out of sight', async () => {
  const { PRIVATE_BOTS } = await import('../server/config.ts'); PRIVATE_BOTS.add('maya'); gw.emit('up'); await until('not to be picked', async () => !(await J<GroupSetup>('/api/groups')).bots.some((b) => b.bot === 'maya')); assert.equal((await J('/api/groups', { bots: ['ada', 'maya'] })).code, 'no_bot');
  room.set('desk:2', { room_id: 'desk:2', name: 'Theirs', members: [{ member_id: 'ada', profile: 'ada', handle: 'Ada' }, { member_id: 'maya', profile: 'maya', handle: 'Maya' }], revision: 1, created_at: 5, log: [], status: {} }); put('desk:2', 'message.user', { text: 'Private' }, { kind: 'user', id: 'desktop' }); tell('desk:2'); await new Promise((r) => setTimeout(r, 150)); assert.equal(t('group:desk:2'), null); assert.equal(calls.filter((c) => c.m === 'groups.log' && c.p.room_id === 'desk:2').length, 0); room.delete('desk:2'); PRIVATE_BOTS.delete('maya');
});

test('names and handles', () => {
  assert.deepEqual(G.handles([{ bot: 'a', name: 'All' }, { bot: 'b', name: 'Ada.' }, { bot: 'c', name: 'ada' }, { bot: 'd', name: '小明' }]), ['a', 'Ada', 'c', 'd']); assert.deepEqual(G.called('hi @everyone', [{ handle: 'a' }, { handle: 'b' }]), ['a', 'b']);
  assert.equal(G.address('mail ada@adam.com, @adam', [{ bot: 'ada', name: 'Ada', handle: 'Ada' }]), 'mail ada@adam.com, @adam'); assert.equal(G.address('@maya-lim @maya. @Maya Lim, @maya-limo', [{ bot: 'maya', name: 'Maya Lim', handle: 'Maya-Lim' }]), '@Maya-Lim @Maya-Lim @Maya-Lim, @maya-limo'); const ada = [{ bot: 'ada', name: 'Ada', handle: 'Ada' }]; for (const x of ['(ask @Ada.)', '"@Ada."', '**@Ada:** hi', '@Ada:check this', '@Ada.,']) assert.deepEqual(G.called(G.address(x, ada), ada), ['Ada'], x); assert.equal(G.address('@Sam hi, @b', [{ bot: 'a', name: 'Sam', handle: 'Sam' }, { bot: 'b', name: 'Sam', handle: 'b' }]), '@Sam hi, @b'); assert.equal(G.named('ok @Ada.', [{ handle: 'Ada', name: 'Q U O' }]), 'ok @Q U O.');
});
