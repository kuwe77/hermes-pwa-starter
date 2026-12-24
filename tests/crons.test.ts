import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { CronDeps } from '../server/crons.ts';
import type { Ctx, Env } from '../server/ctx.ts';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-crons-'));
process.env.HERMES_HOME = path.join(root, 'default-home');
process.env.HERMES_PWA_DATA = path.join(root, 'data');
after(() => clear(root));

const { openStore } = await import('../server/db.ts');
const { createBus } = await import('../server/bus.ts');
const { createSettings } = await import('../server/settings.ts');
const { createCards, HttpError } = await import('../server/cards.ts');
const { createCrons, errorLine, isSilent, parseOutput, peekHermesDb, register, scheduleText, unlink } = await import('../server/crons.ts');
const { SAFETY, safetyOf } = await import('../server/cron-safety.ts');

const SAFE = 'aaaaaaaaaaa1', PUBLISHES = 'aaaaaaaaaaa2', XM = 'aaaaaaaaaaa3', POLL = 'aaaaaaaaaaa4', PAUSED = 'aaaaaaaaaaa5', OTHERS = 'aaaaaaaaaaa6';
Object.assign(SAFETY, { [PUBLISHES]: { risk: 'blocked', effect: 'Posts in public.' }, [XM]: { risk: 'careful', effect: 'Makes new drafts.', direct: true } });
const iso = (t: number) => new Date(t).toISOString();
const pad = (n: number) => String(n).padStart(2, '0');
const stem = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`; };
const agentDoc = (prompt: string, answer: string) => `# Cron Job: X\n\n**Job ID:** x\n**Run Time:** now\n**Schedule:** daily\n\n**Prompt Characters:** ${[...prompt].length}\n## Prompt\n\n${prompt}\n\n**Response Characters:** ${[...answer].length}\n## Response\n\n${answer}\n`;
const scriptDoc = (out: string) => `# Cron Job: X\n\n**Job ID:** x\n**Run Time:** now\n**Mode:** no_agent (script)\n\n---\n\n${out}\n`;

let n = 0;
function world() {
  const home = path.join(root, `home${++n}`);
  fs.mkdirSync(path.join(home, 'cron'), { recursive: true }); fs.mkdirSync(path.join(home, 'profiles/secret/cron'), { recursive: true });
  const jobs: any[] = [
    { id: SAFE, name: 'Sales report', schedule: { kind: 'cron', expr: '0 14 * * *' }, enabled: true, state: 'scheduled', deliver: 'telegram:111111111', last_status: 'ok', script: 'a.py' },
    { id: PUBLISHES, name: 'Posts', schedule: { kind: 'interval', minutes: 240 }, enabled: true, state: 'scheduled', deliver: 'telegram:-1001111111111:23' },
    { id: XM, name: 'Drafts', schedule: { kind: 'cron', expr: '15 7 * * *' }, enabled: true, state: 'scheduled', deliver: 'telegram:-1001111111111:2' },
    { id: POLL, name: 'Daily review', schedule: { kind: 'cron', expr: '0 9 * * *' }, enabled: true, state: 'scheduled', deliver: 'origin', origin: { chat_id: '-1001111111111', thread_id: 12 } },
    { id: PAUSED, name: 'Calendar', schedule: { kind: 'cron', expr: '0 8,23 * * *' }, enabled: false, state: 'paused', deliver: 'local' },
  ];
  const writeJobs = () => fs.writeFileSync(path.join(home, 'cron/jobs.json'), JSON.stringify({ jobs }));
  writeJobs();
  fs.writeFileSync(path.join(home, 'profiles/secret/cron/jobs.json'), JSON.stringify({ jobs: [{ id: OTHERS, name: 'Meal plan', schedule: { kind: 'cron', expr: '30 6 * * *' }, enabled: true, state: 'scheduled', deliver: 'telegram:-1002222222222:5' }] }));
  const ledger = new DatabaseSync(path.join(home, 'cron/executions.db'));
  ledger.exec('CREATE TABLE executions(id TEXT PRIMARY KEY, job_id TEXT, status TEXT, claimed_at TEXT, started_at TEXT, finished_at TEXT, error TEXT, delivery_outcome TEXT)');
  const exec = (id: string, job: string, status: string, at: number, len: number | null, error: string | null = null) => ledger.prepare('INSERT OR REPLACE INTO executions VALUES(?,?,?,?,?,?,?,?)').run(id, job, status, iso(at), iso(at), len === null ? null : iso(at + len), error, status === 'completed' ? 'suppressed' : null);
  const output = (job: string, at: number, text: string) => { const d = path.join(home, 'cron/output', job); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${stem(at)}.md`), text); };

  const db = openStore(':memory:'); const bus = createBus(); const settings = createSettings(db, bus);
  const events: any[] = []; bus.on((e) => events.push(e));
  const alerts: any[] = [], calls: any[] = [];
  const cards = createCards(db, bus, { opened() {}, settled() {} });
  const gw = new EventEmitter();
  const ctx = {
    db, bus, settings, cards, gw, audit() {},
    push: { notify: async (x: any) => { alerts.push(x); return 1; }, vapidKey: () => '' },
    files: { capture: () => null, media: () => null, storedPath: () => null },
    topics: { fromDeliver: (t: string) => { const m = t.match(/^telegram:(-?\d+)(?::(\d+))?$/); return !m ? null : m[1] === '111111111' ? 'dm' : m[1] === '-1001111111111' ? `t:${m[2]}` : null; }, get: (id: string) => (/^(?:dm|t:\d+)$/.test(id) ? { id } : null) },
  } as unknown as Ctx;
  const deps: CronDeps & { answer: any } = {
    home, answer: { status: 202, body: { claimed: true } },
    rpc: async (bot, params) => {
      calls.push(['rpc', bot, params]);
      if (params.action === 'list') return { jobs: jobs.map((j) => ({ job_id: j.id, name: j.name, enabled: j.enabled, state: j.state, deliver: j.deliver })) };
      const j = jobs.find((x) => x.id === params.name); if (j) { j.enabled = params.action === 'resume'; j.state = j.enabled ? 'scheduled' : 'paused'; writeJobs(); }
      return { success: true };
    },
    runNow: async (id, h) => { calls.push(['run', id, h]); if (deps.answer instanceof Error) throw deps.answer; return deps.answer; },
  };
  const app = new Hono<Env>();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e) }, 500)));
  return { home, jobs, writeJobs, exec, output, db, ctx, cards, events, alerts, calls, deps, app, crons: createCrons(ctx, deps) };
}
const post = (app: Hono<Env>, url: string, json: unknown = {}) => app.request(url, { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } });

test('agent output is the last answer, even when the prompt or the answer quotes the heading', () => {
  const quoted = 'Use this format:\n\n**Response Characters:** 5\n## Response\n\nhello';
  assert.equal(parseOutput(agentDoc(quoted, 'Real answer 🎉')).text, 'Real answer 🎉');
  assert.equal(parseOutput(agentDoc('p', 'Before\n\n## Response\n\nafter')).text, 'Before\n\n## Response\n\nafter');
  assert.equal(parseOutput('# Cron Job: X\n\n## Prompt\n\n## Response\nfake\n\n## Response\n\nold file').text, 'old file');
});
test('silent, gated, failed and empty runs are told apart', () => {
  assert.deepEqual(parseOutput(agentDoc('p', '[SILENT]')), { text: '', silent: true, failed: false });
  assert.ok(parseOutput('# Cron Job: X\n\n**Mode:** no_agent (script)\n**Status:** silent (empty output)\n').silent);
  assert.ok(parseOutput('# Cron Job: X\n\n**Job ID:** 1\n\nScript gate returned `wakeAgent=false` — agent skipped.\n').silent);
  const bad = parseOutput('# Cron Job: X\n\n**Mode:** no_agent (script)\n**Status:** script failed\n\nScript exited with code 1\nstdout:\nIt broke\n---\nmore\n');
  assert.ok(bad.failed && bad.text.includes('It broke') && bad.text.includes('more'));
  assert.ok(parseOutput('').failed);
  assert.deepEqual(parseOutput(agentDoc('p', '[CRON_FAILURE]\nchild failed')), { text: 'child failed', silent: false, failed: true });
  assert.equal(parseOutput(scriptDoc('Report\n\n---\n\n## Response\n\nkept')).text, 'Report\n\n---\n\n## Response\n\nkept');
  assert.equal(isSilent('Nothing is silent here'), false);
  assert.equal(errorLine('Script exited with code 1\nstdout:\n❌ **It broke**'), 'It broke');
  assert.equal(errorLine('Traceback (most recent call last):\n  File "x"\nValueError: no key'), 'ValueError: no key');
});
test('schedules read like a person wrote them', () => {
  assert.equal(scheduleText({ kind: 'cron', expr: '15 7 * * *' }), 'Daily, 7:15 am');
  assert.equal(scheduleText({ kind: 'cron', expr: '0 9,14,18 * * *' }), 'Daily, 9 am, 2 pm, 6 pm');
  assert.equal(scheduleText({ kind: 'cron', expr: '*/5 10-11 * * *' }), 'Every 5 minutes, 10 am to 12 pm');
  assert.equal(scheduleText({ kind: 'cron', expr: '17 * * * *' }), 'Every hour at :17');
  assert.equal(scheduleText({ kind: 'interval', minutes: 240 }), 'Every 4 hours');
  assert.equal(scheduleText({ kind: 'cron', expr: '0 9 1 * *' }), '0 9 1 * *');
});
test('every job has one plain sentence, and unknown ones are careful', () => {
  for (const [id, s] of Object.entries(SAFETY)) assert.match(s.effect, /^[A-Z][^\n]+\.$/, id);
  assert.equal(safetyOf({ id: 'nope' }).risk, 'careful');
  assert.equal(safetyOf({ id: 'constructor' }).risk, 'careful');
  assert.match(safetyOf({ id: 'new', schedule: { kind: 'once' } }).effect, /one-time/); assert.equal(safetyOf({ id: 'new', bot: 'secret' }).risk, 'blocked');
});

test('list merges the gateway, the file and the other profile, and survives the gateway being away', async () => {
  const w = world();
  const list = await w.crons.list(); const by = (id: string) => list.find((c) => c.id === id)!;
  assert.equal(list.length, 6);
  assert.equal(by(OTHERS).bot, 'secret'); assert.equal(by(OTHERS).topicId, null); assert.equal(by(OTHERS).risk, 'blocked');
  assert.equal(by(POLL).topicId, 't:12'); assert.equal(by(SAFE).topicId, 'dm'); assert.equal(by(SAFE).deliverTo, 'chat');
  assert.equal(by(PAUSED).deliverTo, 'none');
  assert.ok(w.calls.some((c) => c[2].include_disabled === true));
  w.deps.rpc = async () => { throw new Error('away'); };
  assert.equal((await w.crons.list()).length, 6);
});

test('history joins the ledger with its output; the first look is quiet', () => {
  const w = world(); const t = Date.now() - 3_600_000;
  w.exec('e1', SAFE, 'completed', t, 5000); w.output(SAFE, t + 4000, scriptDoc('**Sales** today: 2'));
  w.exec('e2', PUBLISHES, 'failed', t, 5000, 'Script exited with code 1\nstdout:\nBrowser died');
  w.output(SAFE, t - 86_400_000, scriptDoc('Older report'));
  assert.deepEqual(w.crons.sync(), []);
  w.crons.backfill();
  const runs = w.crons.runs(SAFE);
  assert.deepEqual(runs.map((r) => [r.preview, r.ms]), [['Sales today: 2', 5000], ['Older report', null]]);
  assert.equal(w.crons.detail(SAFE, 'e1').output, '**Sales** today: 2');
  assert.throws(() => w.crons.detail(XM, 'e1'), /not stored/);
  assert.equal(w.crons.runs(PUBLISHES)[0].preview, 'Browser died');
  assert.equal(w.alerts.length + w.events.length, 0);
  w.crons.backfill(); w.crons.sync();
  assert.equal(w.crons.runs(SAFE).length, 2);
});
test('a running job finishes once, and a job that sends its own cards does not claim it had nothing', () => {
  const w = world(); w.crons.sync(); const t = Date.now() - 60_000;
  w.exec('r', XM, 'running', t, null); w.crons.sync();
  assert.equal(w.crons.runs(XM)[0].status, 'running'); assert.equal(w.events.length, 0);
  w.exec('r', XM, 'completed', t, 50_000); w.crons.sync(); w.crons.sync();
  assert.equal(w.events.filter((e) => e.type === 'cron').length, 1);
  assert.match(w.crons.runs(XM)[0].preview, /sent on their own/); assert.equal(w.crons.runs(XM)[0].silent, true);
});
test('a failing job alerts once until it recovers, and respects the setting', () => {
  const w = world(); w.crons.sync(); let t = Date.now() - 500_000;
  const go = (id: string, status: string) => { w.exec(id, SAFE, status, (t += 20_000), 1000, status === 'failed' ? 'It broke' : null); w.crons.sync(); };
  go('a', 'failed'); go('b', 'failed'); assert.equal(w.alerts.length, 1);
  assert.equal(w.alerts[0].body, 'Sales report: It broke'); assert.ok(!w.alerts[0].privateBody.includes('Sales report'));
  go('c', 'completed'); go('d', 'failed'); assert.equal(w.alerts.length, 2);
  go('e', 'completed'); w.ctx.settings.set({ notifyCrons: false }); go('f', 'failed'); assert.equal(w.alerts.length, 2);
});

test('Run now refuses what it should and only then asks Hermes', async () => {
  const w = world(); register(w.app, w.ctx, w.deps);
  const runs = () => w.calls.filter((c) => c[0] === 'run').length;
  const code = async (id: string, b: unknown) => { const r = await post(w.app, `/api/crons/${id}/run`, b); return [r.status, ((await r.json()) as any).code]; };
  assert.deepEqual(await code(PUBLISHES, { confirm: true }), [409, 'blocked']);
  assert.deepEqual(await code(OTHERS, { confirm: true }), [409, 'blocked']);
  assert.deepEqual(await code(PAUSED, { confirm: true }), [409, 'paused']);
  assert.deepEqual(await code(SAFE, {}), [400, 'confirm']);
  assert.deepEqual(await code('zzz', { confirm: true }), [404, 'no_cron']);
  w.exec('busy', SAFE, 'running', Date.now(), null);
  assert.deepEqual(await code(SAFE, { confirm: true }), [409, 'busy']);
  w.exec('busy', SAFE, 'completed', Date.now() - 5000, 1000);
  assert.equal(runs(), 0);
  assert.equal((await code(SAFE, { confirm: true }))[0], 200); assert.equal(runs(), 1);
  assert.deepEqual(w.calls.at(-1), ['run', SAFE, w.home]);
  w.deps.answer = { status: 200, body: { claimed: false } }; assert.deepEqual(await code(SAFE, { confirm: true }), [409, 'busy']);
  w.deps.answer = new Error('Hermes did not answer'); assert.deepEqual(await code(SAFE, { confirm: true }), [504, 'unknown']);
  w.deps.answer = Object.assign(new Error('x'), { code: 'ENOENT' }); assert.deepEqual(await code(SAFE, { confirm: true }), [503, 'offline']);
});
test('pause and resume go through Hermes; an overdue resume asks first', async () => {
  const w = world(); register(w.app, w.ctx, w.deps);
  let r = await post(w.app, `/api/crons/${SAFE}/pause`); assert.equal(((await r.json()) as any).enabled, false);
  assert.deepEqual(w.calls.at(-1), ['rpc', 'default', { action: 'pause', name: SAFE }]);
  for (const j of w.jobs) j.next_run_at = iso(Date.now() - 60_000);
  w.writeJobs();
  r = await post(w.app, `/api/crons/${SAFE}/resume`); assert.equal(((await r.json()) as any).code, 'confirm', 'a job nobody marked asks too');
  r = await post(w.app, `/api/crons/${SAFE}/resume`, { confirm: true }); assert.equal(((await r.json()) as any).enabled, true);
  await post(w.app, `/api/crons/${PUBLISHES}/pause`); const before = w.calls.length;
  r = await post(w.app, `/api/crons/${PUBLISHES}/resume`); assert.equal(((await r.json()) as any).code, 'confirm'); assert.equal(w.calls.length, before);
  r = await post(w.app, `/api/crons/${PUBLISHES}/resume`, { confirm: true }); assert.equal(((await r.json()) as any).enabled, true);
  const calls = w.calls.length; for (const what of ['pause', 'resume', 'test']) assert.equal(((await (await post(w.app, `/api/crons/${OTHERS}/${what}`)).json()) as any).code, 'private'); assert.equal(w.calls.length, calls, 'a job of someone else is only listed');
});

test('a test replay touches cards only and strips every link', async () => {
  const w = world(); register(w.app, w.ctx, w.deps); const t = Date.now() - 3_600_000;
  w.exec('p1', POLL, 'completed', t, 9000);
  w.output(POLL, t + 8000, agentDoc('p', 'Chase [Ali](https://wa.me/60123?text=hi) or https://x.test/api/deliver?id=1&a=send'));
  w.crons.sync();
  const r = (await (await post(w.app, `/api/crons/${POLL}/test`)).json()) as any;
  assert.equal(r.ok, true); assert.equal(r.cardIds.length, 1); assert.equal(w.calls.length, 0);
  const [info] = r.cardIds.map((id: string) => w.cards.get(id));
  assert.equal(info.title, 'Test: Daily review'); assert.equal(info.test, true); assert.equal(info.state, 'info'); assert.equal(info.topicId, 't:12');
  assert.ok(!/wa\.me|https?:|deliver/.test(info.body)); assert.ok(info.body.includes('Ali'));
  const none = (await (await post(w.app, `/api/crons/${SAFE}/test`)).json()) as any;
  const p = w.cards.get(none.cardIds[0])!; assert.deepEqual([none.ok, none.preview, none.cardIds.length, p.state, p.needsYou], [true, true, 1, 'info', false]); assert.match(p.body, /^(Not run yet|No saved run)/); assert.equal(w.calls.length, 0);
});
test('a job that stays on the computer shows its test in the direct chat, else in the first chat, else only in words', () => {
  const w = world(); w.crons.sync(); const t = Date.now() - 3_600_000; w.exec('l1', PAUSED, 'completed', t, 9000); w.output(PAUSED, t + 8000, scriptDoc('Copied 3 events')); w.crons.sync();
  const chats = (...ids: string[]) => { w.ctx.topics.get = ((id: string) => (ids.includes(id) ? { id } : null)) as any; w.ctx.topics.list = (() => ids.map((id) => ({ id }))) as any; return w.crons.replay(PAUSED); };
  const r = chats('dm', 'app:1'); assert.equal(r.topicId, 'dm'); assert.equal(w.cards.get(r.cardIds[0])!.topicId, 'dm');
  assert.equal(chats('app:1').topicId, 'app:1');
  w.jobs.find((j: any) => j.id === PAUSED).deliver = 'telegram:-1001111111111:77'; w.writeJobs(); assert.equal(chats('app:1').topicId, 'app:1', 'a topic the app does not have is not linked to');
  const none = chats(); assert.deepEqual([none.ok, none.topicId, none.cardIds], [true, null, []]); assert.match(none.note, /no chat to show it in yet/);
});
test('test all replays every active job and runs nothing', async () => {
  const w = world(); register(w.app, w.ctx, w.deps);
  const t = Date.now() - 3_600_000; w.exec('s1', SAFE, 'completed', t, 9000); w.output(SAFE, t + 8000, scriptDoc('0 today')); w.crons.sync();
  const r = (await (await post(w.app, '/api/crons/test-all')).json()) as any[];
  assert.deepEqual(r.map((x) => x.cronId).sort(), [SAFE, PUBLISHES, XM, POLL].sort(), 'paused jobs and those of a private bot are left out');
  assert.ok(r.every((x) => x.ok)); assert.equal(w.calls.length, 0); assert.equal(w.alerts.length, 0); assert.equal(w.cards.open().length, 0);
});
test('reading the ledger leaves no files beside it', () => {
  const file = path.join(root, 'wal.db'); const d = new DatabaseSync(file); d.exec('PRAGMA journal_mode=WAL; CREATE TABLE t(a); INSERT INTO t VALUES(1)'); d.close();
  const r = peekHermesDb(file)!; assert.equal((r.prepare('SELECT a FROM t').get() as any).a, 1); r.close();
  assert.deepEqual(fs.readdirSync(root).filter((f) => f.startsWith('wal.db')), ['wal.db']);
  const live = new DatabaseSync(file); live.exec('INSERT INTO t VALUES(2)');
  const s = peekHermesDb(file)!; assert.equal((s.prepare('SELECT count(*) n FROM t').get() as any).n, 2); s.close(); live.close();
});
test('unlink keeps the words', () => {
  assert.equal(unlink('see <https://b.co/x_1> now'), 'see (link removed) now');
  assert.equal(unlink('[a](https://b.co/x_(1)) ![pic](file:///x) <a href="https://z">z</a> www.q.com'), 'a pic z (link removed)');
});
