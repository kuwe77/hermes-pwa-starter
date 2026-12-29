import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { clear } from './clear.ts';

// Every path below is a throwaway folder. Nothing here can reach the live Hermes.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-bots-'));
process.env.HERMES_HOME = path.join(root, 'hermes');
process.env.HERMES_PWA_DATA = path.join(root, 'data');
const H = process.env.HERMES_HOME;
const { openStore } = await import('../server/db.ts');
const { HttpError } = await import('../server/cards.ts');
const { redact, persona, register, myMidnight, yamlList } = await import('../server/bots.ts');
const { GROUP_CHAT } = await import('../server/config.ts');
test.after(() => clear(root));

const now = Date.now(); const today = myMidnight(now) / 1000; const DAY = 86_400;
function history(file: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE sessions(id TEXT PRIMARY KEY, source TEXT, chat_id TEXT, thread_id TEXT, parent_session_id TEXT, model TEXT, started_at REAL, last_activity_at REAL, input_tokens INTEGER, output_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER);
    CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, timestamp REAL, display_order INTEGER, display_kind TEXT, _compressed_summary INTEGER DEFAULT 0);
    CREATE TABLE session_model_usage(session_id TEXT, model TEXT, input_tokens INTEGER DEFAULT 0, output_tokens INTEGER DEFAULT 0, cache_write_tokens INTEGER DEFAULT 0);`);
  return db;
}
const main = history(path.join(H, 'state.db'));
const say = (s: string, role: string, at: number, order: number) => main.prepare('INSERT INTO messages(session_id,role,timestamp,display_order) VALUES(?,?,?,?)').run(s, role, at, order);
// A long-lived topic: half of it is 40 days old, a quarter yesterday, a quarter just after midnight in local.
main.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('S1', 'telegram', GROUP_CHAT, '12', null, 'm-a', today - 40 * DAY, today + 60, 600, 200, 9_999_999, 200);
[[-40 * DAY, 1], [-40 * DAY + 5, 2], [-60, 3], [60, 4]].forEach(([d, o], i) => say('S1', i % 2 ? 'assistant' : 'user', today + d, o));
say('S1', 'user', today - 60, 3); // the same message again after a compaction
main.prepare('DELETE FROM messages WHERE id=?').run(3); // keep four rows, one of them the re-inserted copy
main.prepare('INSERT INTO session_model_usage VALUES(?,?,?,?,?)').run('S1', 'm-a', 300, 0, 0);
main.prepare('INSERT INTO session_model_usage VALUES(?,?,?,?,?)').run('S1', 'm-b', 100, 0, 0);
main.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('C1', 'cron', null, null, null, 'm-a', today + 30, today + 30, 50, 50, 0, 0);
main.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run('SUB', 'subagent', null, null, 'S1', 'm-a', today + 30, today + 30, 10, 0, 0, 0);
main.close();
history(path.join(H, 'profiles/secret/state.db')).close(); history(path.join(H, 'profiles/quill/state.db')).close();
const put = (f: string, t: string) => { fs.mkdirSync(path.dirname(path.join(H, f)), { recursive: true }); fs.writeFileSync(path.join(H, f), t); };
put('memories/MEMORY.md', 'Likes short replies.\nAPI key: abcd1234efgh\nSee ~/.hermes/notes.md');
put('profiles/secret/memories/MEMORY.md', 'private things');
put('profiles/quill/skills/productivity/invoice/SKILL.md', '#'); put('profiles/quill/skills/loose/SKILL.md', '#');

function setup(over: { served?: string[]; work?: number; configure?: any; mutate?: (params: any, n: number) => any; pinned?: boolean; info?: object; can?: object; topic?: object } = {}) {
  const calls: { method: string; params: any }[] = []; const verbs: { verb: string; params: any; parked: boolean }[] = []; const on = new Set(over.served ?? ['default', 'secret', 'quill']);
  const soul = { quill: 'old soul' } as Record<string, string>;
  let off = ['loose']; let picks = 0;
  const gw = { state: 'live', rpc: async (method: string, params: any = {}) => {
    calls.push({ method, params });
    if (method === 'profiles.list') return { profiles: [{ name: 'default', description: '', model: 'gpt-a', provider: 'codex', skill_count: 150, has_avatar: true }, { name: 'secret', description: 'secret — personal assistant on a bot.', model: '', provider: '', skill_count: 0 }, { name: 'quill', description: 'Quill — Sample Studio quotations (PDF) and proposals. More text.', model: '', provider: '', skill_count: 0 }] };
    if (method === 'profiles.describe') return { name: params.name, soul: soul[params.name] ?? 'soul', model: { default: 'gpt-a', provider: 'codex' }, description: params.name === 'quill' ? 'Quill - quotes' : '', skills: ['loose', 'invoice', 'hermes-agent'].map((name) => ({ name, enabled: !off.includes(name) })), toolsets_pinned: !!over.pinned, toolsets: [{ name: 'files', label: 'Files', description: 'read', tool_count: 3, enabled: false }, { name: 'web', label: '🔍 Web Search', description: 'web_search', tool_count: 2, enabled: true }] };
    if (method === 'profiles.configure') { if (over.configure) return over.configure; if (params.soul) soul[params.name] = params.soul; if (params.disabled_skills) { await new Promise((ok) => setTimeout(ok, 5)); off = params.disabled_skills.filter((n: string) => n !== 'hermes-agent'); } return { ok: true, applied: { soul: true } }; }
    if (method === 'profiles.create') { if (params.name === 'root') throw Object.assign(new Error('reserved'), { code: 4062 }); return { ok: true, name: params.name, warnings: [] }; }
    if (method === 'session.info') return { model: 'gpt-a', provider: 'codex', ...over.info };
    if (method === 'session.resume') return { session_id: 'ROOT', revision: 4, execution_generation: 2 };
    if (method === 'session.mutate') return over.mutate ? over.mutate(params, ++picks) : { model: params.payload.model, provider: params.payload.provider, revision: 5 };
    if (method === 'model.options') return { providers: [{ slug: 'codex', name: 'Codex', authenticated: true, models: ['gpt-a', 'gpt-b'], unavailable_models: ['gpt-b'], ...(over.can ? { capabilities: { 'gpt-a': over.can } } : {}) }, { slug: 'claude', name: 'Claude', authenticated: true, models: ['opus'] }, { slug: 'x', name: 'X', authenticated: false, models: ['y'] }] };
    throw new Error(`unexpected ${method}`);
  } };
  const ctl = async (verb: string, params: any = {}) => {
    verbs.push({ verb, params, parked: params.name ? fs.existsSync(path.join(H, 'profiles', params.name, 'gateway.parked')) : false });
    if (verb === 'identify') return { pid: 7, start_time: now / 10 - 6000, hermes_home: H, state: 'ready', code_version: '1.0.2', instance_id: 'secret-instance', served_profiles: [...on].map((n) => ({ profile_id: n === 'default' ? H : path.join(H, 'profiles', n) })) };
    if (verb === 'status') return { gateway_state: 'running', argv: ['x'], platforms: { telegram: { state: 'connected', writer_pid: 7 }, 'secret:telegram': { state: 'connected', writer_pid: 7 }, webhook: { state: 'disconnected', writer_pid: 3 } } };
    if (verb === 'active-work') return { active_agents: over.work ?? 0 };
    if (verb === 'unserve-profile') { if (!params.follow) return { pending: true, follow: true }; on.delete(params.name); return { unserved: params.name }; }
    if (verb === 'serve-profile') { on.add(params.name); return { served: params.name }; }
    throw new Error(verb);
  };
  const db = openStore(':memory:'); const app = new Hono<any>(); const audits: string[] = []; const touched: string[] = [];
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : (console.error(e), c.json({ error: 'x' }, 500))));
  app.use('*', async (c, next) => { c.set('device', { id: 'd1' }); await next(); });
  app.get('/api/crons', (c) => c.json(c.req.header('cookie') ? [{ id: 'j1', bot: 'quill' }, { id: 'j2', bot: 'default' }] : []));
  register(app, { db, gw, topics: { bySession: () => null, get: (id: string) => (id === 't:12' ? { id, name: 'Work', sessionId: 'S1', model: null, ...over.topic } : id === 't:9' ? { id, name: 'New', sessionId: null, model: null } : null), touch: (id: string) => touched.push(id), line: (id: string) => (id === 't:12' ? { gw, sessionId: 'S1' } : null), roll: async () => {} }, audit: (_d: any, a: string, x: string) => audits.push(`${a} ${x}`) } as any, ctl as any);
  const call = async (p: string, method = 'GET', body?: unknown) => { const r = await app.request(p, { method, headers: { cookie: 'a=b' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json() as any }; };
  return { call, calls, verbs, audits, touched, gw };
}

test('redact hides credentials and leaves ordinary notes alone', () => {
  const secrets = ['sk-' + 'a1'.repeat(12), 'ghp_' + 'Ab3'.repeat(10), '123456789:' + 'Ab-9'.repeat(9), 'eyJ' + 'hbGciOi12'.repeat(2) + '.abc.def'];
  for (const s of secrets) assert.ok(!redact(`note ${s} end`).includes(s), s);
  assert.equal(redact('password: hunter22, then go'), 'password: [hidden], then go');
  assert.equal(redact('the pin is 4821 ok'), 'the pin is [hidden] ok');
  assert.equal(redact('postgres://me:pw123@host/db'), 'postgres://me:[hidden]@host/db');
  for (const t of ['The token is stored in the keychain', 'API key: ~/.hermes/secrets/x', 'Use topic -1001111111111:12', 'skill daily-memory-with-a-long-name-here', '2026-12-22']) assert.equal(redact(t), t);
});

test('persona takes the name and a short role from the description or the soul', () => {
  assert.deepEqual([persona('default', '').name, persona('secret', 'x').name], ['Hermes', 'secret']);
  const quill = persona('quill', 'Quill — Sample Studio quotations (PDF) and proposals. More text.');
  assert.equal(quill.name, 'Quill'); assert.equal(quill.role, 'Sample Studio quotations and proposals');
  assert.equal(persona('editor', 'Independent editor. Rejects baku.', '# English Language QA\n\nYou are…').name, 'English Language QA');
});

test('the list fills in models for every bot and reads state from Hermes', async () => {
  const { json } = await setup({ served: ['default', 'secret'] }).call('/api/bots');
  assert.deepEqual(json.map((b: any) => [b.id, b.name, b.model, b.skills, b.state, b.isMain]), [['default', 'Hermes', 'gpt-a', 150, 'on', true], ['secret', 'secret', 'gpt-a', 3, 'on', false], ['quill', 'Quill', 'gpt-a', 3, 'off', false]]);
});

test('details carry skill groups and own crons, and memory only for bots that are not shared', async () => {
  const { call } = setup();
  const quill = (await call('/api/bots/quill')).json;
  assert.deepEqual(quill.skills, [{ name: 'hermes-agent', category: 'general', enabled: true }, { name: 'loose', category: 'general', enabled: false }, { name: 'invoice', category: 'productivity', enabled: true }]);
  assert.equal(quill.description, 'Quill - quotes');
  assert.deepEqual(quill.toolsets, [{ name: 'Files', description: 'read', enabled: false, tools: 3 }, { name: 'Web Search', description: 'web_search', enabled: true, tools: 2 }]);
  assert.deepEqual(quill.crons.map((c: any) => c.id), ['j1']);
  const secret = (await call('/api/bots/secret')).json;
  assert.equal(secret.memory, null); assert.ok(!JSON.stringify(secret).includes('private things'));
  assert.equal(secret.bot.locked, true); assert.equal(secret.soul, ''); for (const [path, method] of [['pause', 'POST'], ['resume', 'POST'], ['', 'PATCH']]) assert.equal((await call(`/api/bots/secret${path && `/${path}`}`, method, { soul: 'x' })).status, 403, path || method);
  const bot = (await call('/api/bots/default')).json;
  assert.match(bot.memory, /Likes short replies/); assert.ok(!bot.memory.includes('abcd1234efgh'));
  assert.equal((await call('/api/bots/nope')).status, 404);
});

test('a soul edit is backed up first, and an empty or half-hidden one is refused', async () => {
  const s = setup();
  for (const soul of ['', '  \n', 'be nice [hidden]']) assert.equal((await s.call('/api/bots/quill', 'PATCH', { soul })).status, 400);
  assert.ok(!s.calls.some((c) => c.method === 'profiles.configure'));
  assert.equal((await s.call('/api/bots/quill', 'PATCH', { soul: 'new soul' })).status, 200);
  const dir = path.join(process.env.HERMES_PWA_DATA!, 'backups'); const files = fs.readdirSync(dir);
  assert.equal(files.length, 1); assert.match(files[0], /^soul-quill-\d{4}-/);
  assert.equal(fs.readFileSync(path.join(dir, files[0]), 'utf8'), 'old soul'); if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, files[0])).mode & 0o777, 0o600);
  assert.deepEqual(s.calls.find((c) => c.method === 'profiles.configure')!.params, { name: 'quill', soul: 'new soul' });
});

test('a model change is checked against the list, and cost questions come back to the person', async () => {
  const s = setup();
  assert.equal((await s.call('/api/bots/quill', 'PATCH', { model: 'gpt-b' })).status, 400);
  await s.call('/api/bots/quill', 'PATCH', { model: 'opus' });
  assert.deepEqual(s.calls.find((c) => c.method === 'profiles.configure')!.params, { name: 'quill', model: 'opus', provider: 'claude' });
  const ask = setup({ configure: { ok: true, applied: {}, confirm_required: true, confirm_message: 'Costs more' } });
  assert.deepEqual(await ask.call('/api/bots/quill', 'PATCH', { model: 'opus' }), { status: 409, json: { error: 'Costs more', code: 'confirm' } });
  assert.equal((await setup({ configure: { ok: false, applied: { model: false } } }).call('/api/bots/quill', 'PATCH', { model: 'opus' })).status, 502);
});

test('a new bot is made by Hermes, never takes a Telegram bot, and cannot shadow another', async () => {
  const { call, calls, verbs, audits } = setup();
  const r = await call('/api/bots', 'POST', { name: '  Mak   Cik ', does: 'Plans meals' });
  assert.deepEqual([r.status, r.json], [200, { id: 'mak-cik', warnings: 0 }]);
  const sent = calls.find((c) => c.method === 'profiles.create')!.params;
  assert.equal(sent.clone_channels, false); assert.equal(sent.description, 'Mak Cik - Plans meals'); assert.match(sent.soul, /Ask Sam before you send/);
  assert.ok(verbs.some((v) => v.verb === 'serve-profile' && v.params.name === 'mak-cik')); assert.ok(audits.length);
  for (const [name, does, status] of [['quill', 'x', 409], ['', 'x', 400], ['../x', 'x', 400], ['好', 'x', 400], ['Ok', '', 400], ['root', 'x', 409]] as const) assert.equal((await call('/api/bots', 'POST', { name, does })).status, status, name);
});
test('pause parks before it stops, follows a slow answer, and resume undoes it', async () => {
  const s = setup(); const mark = path.join(H, 'profiles/quill/gateway.parked');
  const paused = await s.call('/api/bots/quill/pause', 'POST');
  assert.equal(paused.json.state, 'paused'); assert.ok(fs.existsSync(mark));
  const un = s.verbs.filter((v) => v.verb === 'unserve-profile');
  assert.deepEqual(un.map((v) => [v.params, v.parked]), [[{ name: 'quill' }, true], [{ name: 'quill', follow: true }, true]]);
  assert.equal((await s.call('/api/bots/quill/resume', 'POST')).json.state, 'on'); assert.ok(!fs.existsSync(mark));
  assert.deepEqual(s.audits, ['bot.pause quill', 'bot.resume quill']);
});

test('the main bot and a busy bot are never paused', async () => {
  const s = setup({ work: 1 });
  for (const v of ['pause', 'resume']) assert.equal((await s.call(`/api/bots/default/${v}`, 'POST')).status, 400);
  assert.equal((await s.call('/api/bots/quill/pause', 'POST')).status, 409);
  assert.ok(!fs.existsSync(path.join(H, 'profiles/quill/gateway.parked'))); assert.ok(!s.verbs.some((v) => v.verb.includes('serve')));
});

test('a model Hermes leaves out of one answer can still be picked', async () => {
  const s = setup(); let list = ['gpt-a', 'gpt-c']; const rpc = s.gw.rpc;
  s.gw.rpc = (async (m: string, p: any) => (m === 'model.options' ? { model: 'gpt-d', provider: 'codex', providers: [{ slug: 'codex', name: 'Codex', authenticated: true, models: list }] } : rpc.call(s.gw, m, p))) as any;
  assert.deepEqual((await s.call('/api/models')).json[0].models, ['gpt-d', 'gpt-a', 'gpt-c']);
  list = ['gpt-e']; const r = await s.call('/api/topics/t:12/model', 'POST', { model: 'gpt-e', provider: 'codex' });
  assert.notEqual(r.json.code, 'bad_model'); assert.deepEqual((await s.call('/api/models')).json[0].models, ['gpt-d', 'gpt-e', 'gpt-a', 'gpt-c']);
});
test('models lists only what is signed in and usable', async () => {
  assert.deepEqual((await setup().call('/api/models')).json, [{ provider: 'codex', name: 'Codex', models: ['gpt-a'] }, { provider: 'claude', name: 'Claude', models: ['opus'] }]);
});

test('system names live platforms and leaks no identifiers', async () => {
  const { json } = await setup().call('/api/system');
  assert.deepEqual(json.platforms, [{ name: 'Telegram (Hermes)', state: 'connected' }, { name: 'Telegram (secret)', state: 'connected' }]);
  assert.equal(json.gateway.state, 'running'); assert.ok(json.gateway.uptimeMs >= 60_000 && json.gateway.uptimeMs < 90_000);
  assert.ok(!JSON.stringify(json).includes('secret-instance')); assert.ok(json.disk.totalGb > 0 && json.disk.totalGb >= json.disk.freeGb);
});

test('usage spreads a long session over its days in local time', async () => {
  const { json } = await setup().call('/api/usage?days=30');
  assert.equal(json.days.length, 30);
  // 1000 fresh tokens over four messages: 250 today, 250 yesterday, 500 outside the window. Cache reads are left out.
  assert.deepEqual(json.days.slice(0, 2).map((d: any) => [d.tokens, d.turns]), [[250 + 100 + 10, 0], [250, 1]]);
  assert.equal(json.days[0].date, new Date(now + 8 * 3_600_000).toISOString().slice(0, 10));
  assert.deepEqual(json.byTopic, [{ topicId: 't:12', name: 'Work', turns: 1, tokens: 510 }, { topicId: null, name: 'Scheduled jobs', turns: 0, tokens: 100 }]);
  assert.deepEqual(json.byModel, [{ model: 'm-a', tokens: 485 }, { model: 'm-b', tokens: 125 }]);
  assert.equal(json.byBot[0].tokens, 610);
});

test('when Hermes is away the error is a sentence', async () => {
  const app = new Hono<any>(); app.onError((e, c) => c.json({ error: e.message }, (e as any).status ?? 500));
  register(app, { gw: { rpc: async () => { throw new Error('ECONNREFUSED'); } }, topics: {}, audit() {} } as any, (async () => { throw new Error('no'); }) as any);
  const r = await app.request('/api/bots'); assert.equal(r.status, 503); assert.match((await r.json() as any).error, /Hermes did not answer/);
  const s = await app.request('/api/system'); assert.equal((await s.json() as any).gateway.state, 'down');
});

test('a skill list is read exactly, or not at all', () => {
  const yaml = "a: 1\nskills:\n  # note\n  every: 15\n\n# loose comment\n  disabled:\n    - airtable\n    - 'gif-search' # why\n  after: x\nother:\n  disabled:\n  - no\n";
  assert.deepEqual(yamlList(yaml, 'skills', 'disabled'), ['airtable', 'gif-search']);
  assert.deepEqual(yamlList('skills:\n  disabled: [a, "b"]\n', 'skills', 'disabled'), ['a', 'b']);
  assert.deepEqual(yamlList('skills:\n  disabled: []\n', 'skills', 'disabled'), []);
  assert.deepEqual(yamlList('skills:\n  other: 1\nplugins:\n  disabled:\n    - x\n', 'skills', 'disabled'), []);
  assert.deepEqual(yamlList('skills:\n  deep:\n    disabled:\n      - x\n', 'skills', 'disabled'), []);
  for (const odd of ['skills:\n  disabled: *shared\n', 'skills: {disabled: [a]}\n', 'skills:\n  disabled:\n    - {a: b}\n', 'skills:\n  disabled:\n    x: y\n']) assert.equal(yamlList(odd, 'skills', 'disabled'), null, odd);
});

test('a skill switch keeps every other name that was off, even ones Hermes does not list', async () => {
  put('profiles/quill/config.yaml', 'skills:\n  disabled:\n    - not-installed\n    - loose\n');
  const s = setup();
  // Two quick taps: the second starts from what the first one saved.
  const [a, b] = await Promise.all([s.call('/api/bots/quill', 'PATCH', { skill: { name: 'invoice', enabled: false } }), s.call('/api/bots/quill', 'PATCH', { skill: { name: 'loose', enabled: true } })]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  const saves = s.calls.filter((c) => c.method === 'profiles.configure').map((c) => c.params);
  assert.deepEqual(saves[0], { name: 'quill', disabled_skills: ['not-installed', 'loose', 'invoice'] });
  assert.deepEqual(saves[1], { name: 'quill', disabled_skills: ['not-installed', 'invoice'] });
  assert.equal((await s.call('/api/bots/quill', 'PATCH', { skill: { name: 'nope', enabled: true } })).status, 400);
  const stuck = await s.call('/api/bots/quill', 'PATCH', { skill: { name: 'hermes-agent', enabled: false } });
  assert.deepEqual([stuck.status, stuck.json.code], [409, 'kept']);
  put('profiles/quill/config.yaml', 'skills:\n  disabled: *shared\n'); const n = s.calls.filter((c) => c.method === 'profiles.configure').length;
  assert.equal((await s.call('/api/bots/quill', 'PATCH', { skill: { name: 'loose', enabled: false } })).status, 409);
  assert.equal(s.calls.filter((c) => c.method === 'profiles.configure').length, n);
  fs.rmSync(path.join(H, 'profiles/quill/config.yaml'));
});

test('a tool inside a whole kit is not reported as off', async () => {
  put('profiles/quill/config.yaml', 'platform_toolsets:\n  cli:\n  - hermes-cli\n  - web\n');
  assert.deepEqual((await setup({ pinned: true }).call('/api/bots/quill')).json.toolsets.map((t: any) => t.enabled), [null, true]);
  put('profiles/quill/config.yaml', 'platform_toolsets:\n  cli:\n  - web\n');
  assert.deepEqual((await setup({ pinned: true }).call('/api/bots/quill')).json.toolsets.map((t: any) => t.enabled), [false, true]);
  fs.rmSync(path.join(H, 'profiles/quill/config.yaml'));
});

test('a chat model is set on the chat itself, once, and asks before a dear one', async () => {
  const s = setup();
  assert.deepEqual((await s.call('/api/topics/t:12/models')).json, { reasoning: null, current: { model: 'gpt-a', provider: 'codex' }, options: [{ model: 'gpt-a', provider: 'codex', name: 'Codex', label: 'gpt-a (Codex)' }, { model: 'opus', provider: 'claude', name: 'Claude', label: 'opus (Claude)' }] });
  assert.equal((await s.call('/api/topics/t:404/models')).status, 404);
  assert.equal((await s.call('/api/topics/t:9/model', 'POST', { model: 'opus', provider: 'claude' })).json.code, 'no_session');
  assert.equal((await s.call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'codex' })).status, 400);
  assert.deepEqual(await s.call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'claude' }), { status: 200, json: { ok: true, model: 'opus' } });
  const { request_id, ...sent } = s.calls.find((c) => c.method === 'session.mutate')!.params;
  assert.ok(request_id); assert.deepEqual(sent, { session_id: 'ROOT', expected_revision: 4, expected_generation: 2, operation: 'model', payload: { model: 'opus', provider: 'claude' } });
  assert.deepEqual(s.touched, ['t:12']);

  const dear = () => setup({ mutate: (p) => (p.payload.confirm === 'TOKEN' ? { model: p.payload.model } : { status: 'confirmation_required', confirm: 'TOKEN', confirm_message: 'Costs more' }) });
  const no = dear(); assert.deepEqual(await no.call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'claude' }), { status: 409, json: { error: 'Costs more', code: 'confirm' } });
  assert.equal(no.calls.filter((c) => c.method === 'session.mutate').length, 1);
  assert.equal((await dear().call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'claude', confirm: true })).status, 200);
});

test('a chat says how hard it thinks, with the levels its model takes, and changes only itself', async () => {
  const T = '/api/topics/t:12'; const says = async (info: object, can?: object) => (await setup({ info, can }).call(`${T}/models`)).json.reasoning;
  assert.deepEqual(await says({ reasoning_effort: 'high', reasoning_effort_wire: 'high' }), { level: 'high', sends: null, levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] });
  assert.deepEqual(await says({ reasoning_effort: 'ultra', reasoning_effort_wire: 'max' }), { level: 'ultra', sends: 'max', levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] });
  assert.deepEqual(await says({ reasoning_effort: 'low', reasoning_effort_wire: '' }, { reasoning: true, reasoning_efforts: ['low', 'high'], can_disable_reasoning: false }), { level: 'low', sends: null, levels: ['low', 'high'] });
  assert.equal((await says({ reasoning_effort: '', reasoning_effort_wire: '' })).level, 'medium'); assert.equal((await says({ reasoning_effort: 'none', reasoning_effort_wire: '' })).sends, null);
  assert.equal(await says({ reasoning_effort: 'high' }, { reasoning: false }), null);

  const s = setup({ info: { reasoning_effort: 'minimal', reasoning_effort_wire: 'low' } });
  assert.deepEqual(await s.call(`${T}/reasoning`, 'POST', { level: 'minimal' }), { status: 200, json: { level: 'minimal', sends: 'low' } });
  const { request_id, ...sent } = s.calls.find((c) => c.method === 'session.mutate')!.params; assert.ok(request_id);
  assert.deepEqual(sent, { session_id: 'ROOT', expected_revision: 4, expected_generation: 2, operation: 'reasoning', payload: { effort: 'minimal' } });
  // A turn is running: Hermes takes the choice for the next one and still reports the old level.
  assert.deepEqual((await setup({ info: { reasoning_effort: 'ultra', reasoning_effort_wire: 'max' } }).call(`${T}/reasoning`, 'POST', { level: 'low' })).json, { level: 'low', sends: null });
  // So it is shown as chosen until that turn is over, can be taken back, and Hermes is believed again afterwards.
  const info = { reasoning_effort: 'high', reasoning_effort_wire: 'high' }; const topic = { turn: 'working', turnStartedAt: 7 }; const mid = setup({ info, topic }); const level = async () => (await mid.call(`${T}/models`)).json.reasoning.level;
  await mid.call(`${T}/reasoning`, 'POST', { level: 'low' }); assert.equal(await level(), 'low'); await mid.call(`${T}/reasoning`, 'POST', { level: 'high' }); assert.equal(await level(), 'high');
  await mid.call(`${T}/reasoning`, 'POST', { level: 'low' }); topic.turn = 'idle'; assert.equal(await level(), 'low'); info.reasoning_effort = 'low'; assert.equal(await level(), 'low'); info.reasoning_effort = 'high'; assert.equal(await level(), 'high');
  topic.turn = 'working'; await mid.call(`${T}/reasoning`, 'POST', { level: 'low' }); topic.turnStartedAt = 8; assert.equal(await level(), 'high');
  assert.equal((await s.call(`${T}/reasoning`, 'POST', { level: 'hgih' })).status, 400); assert.equal((await s.call('/api/topics/t:9/reasoning', 'POST', { level: 'low' })).json.code, 'no_session');
  assert.equal((await setup({ mutate: () => { throw new Error('gone'); } }).call(`${T}/reasoning`, 'POST', { level: 'low' })).status, 503);
});

test('a chat that moved on is retried once with its new place, and a lost answer is never repeated', async () => {
  const refuse = (reason: string, data?: object) => { throw Object.assign(new Error(reason), { reason, data }); };
  const moved = setup({ mutate: (p, n) => (n === 1 ? refuse('revision_conflict', { revision: 9, execution_generation: 3 }) : { model: p.payload.model }) });
  assert.equal((await moved.call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'claude' })).status, 200);
  assert.deepEqual(moved.calls.filter((c) => c.method === 'session.mutate').map((c) => [c.params.expected_revision, c.params.expected_generation]), [[4, 2], [9, 3]]);
  const lost = setup({ mutate: () => refuse('session.mutate took too long') });
  assert.equal((await lost.call('/api/topics/t:12/model', 'POST', { model: 'opus', provider: 'claude' })).status, 503);
  assert.equal(lost.calls.filter((c) => c.method === 'session.mutate').length, 1);
});
