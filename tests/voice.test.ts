import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { Ctx, Env } from '../server/ctx.ts';
import type { Credential, Deps } from '../server/voice.ts';
import { clear } from './clear.ts';

// config.ts makes its folders when it is imported, so the temp data folder has to be set first.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-test-'));
process.env.HERMES_PWA_DATA = DATA;
const { openStore } = await import('../server/db.ts');
const { HttpError } = await import('../server/cards.ts');
const V = await import('../server/voice.ts');
after(() => clear(DATA));
console.error = () => {};

const OFFER = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
const ANSWER = 'v=0\r\nanswer\r\n';
const TOKEN = 'secret-bearer-value';
const WAV = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(64)]);
type Call = { url: string; init: any };

function setup(o: { replies?: (Response | Error)[]; deps?: Partial<Deps>; transcriber?: string; voice?: string; topic?: object; send?: (t: string, i: any) => Promise<any> } = {}) {
  const calls: Call[] = []; const sent: { topicId: string; input: any }[] = []; const audits: string[] = [];
  const replies = [...(o.replies ?? [])];
  const db = openStore(':memory:');
  const ctx = {
    db, settings: { get: () => ({ transcriber: o.transcriber ?? 'chatgpt', voice: o.voice ?? 'cove' }) }, audit: (_d: any, a: string) => audits.push(a),
    topics: { get: (id: string) => (id === 't:5' ? { id, name: 'Invoices', sessionId: 's1', turn: 'idle', notesOnly: false, ...o.topic } : null), line: () => null, send: async (topicId: string, input: any) => { sent.push({ topicId, input }); return o.send ? o.send(topicId, input) : { clientId: input.clientId, state: 'queued' }; } },
  } as unknown as Ctx;
  const deps: Deps = {
    credential: async () => ({ token: TOKEN, account: 'acct', expiresAt: Date.now() + 1e7 }),
    fetch: (async (url: string, init: any) => { calls.push({ url: String(url), init }); const r = replies.shift(); if (!r) throw new Error('unexpected request'); if (r instanceof Error) throw r; return r; }) as typeof fetch,
    recent: () => [{ role: 'you', text: 'check invoice Siti' }, { role: 'assistant', text: 'Paid. password: hunter2' }],
    local: async () => 'dari mac', ...o.deps,
  };
  const app = new Hono<Env>();
  let device = 'd1';
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e), code: 'internal' }, 500)));
  app.use('*', async (c, next) => { c.set('device', { id: device } as any); await next(); });
  V.register(app, ctx, deps);
  const req = async (p: string, payload?: unknown) => {
    const init = payload === undefined ? {} : payload instanceof FormData ? { method: 'POST', body: payload } : { method: 'POST', body: JSON.stringify(payload) };
    const r = await app.request(`/api/voice/${p}`, init); const text = await r.text();
    assert.ok(!text.includes(TOKEN), 'the bearer must never reach the browser');
    return { status: r.status, body: JSON.parse(text) };
  };
  return { req, calls, sent, db, audits, as: (id: string) => { device = id; } };
}
const legacy = (id = 'rtc_abc') => new Response(ANSWER, { status: 201, headers: { location: `/v1/live/${id}` } });
const start = async (s: ReturnType<typeof setup>) => (await s.req('session', { sdp: OFFER, topicId: 't:5' })).body.callId as string;
const recording = (bytes: Uint8Array = WAV) => { const f = new FormData(); f.set('audio', new File([new Uint8Array(bytes)], 'note.bin')); return f; };
const uploads = () => fs.readdirSync(path.join(DATA, 'uploads'));

test('session sends the exact offer with the briefing first and returns the exact answer', async () => {
  const s = setup({ replies: [legacy()] });
  const r = await s.req('session', { sdp: OFFER, topicId: 't:5', voice: 'maple' });
  assert.equal(r.status, 200);
  assert.deepEqual({ ...r.body, callId: 0 }, { sdp: ANSWER, callId: 0, model: V.MODEL, voice: 'maple', dialect: 'legacy', briefing: null });
  const { headers, body, redirect } = s.calls[0].init; const b = JSON.parse(body);
  assert.equal(headers.authorization, `Bearer ${TOKEN}`); assert.equal(redirect, 'manual');
  assert.equal(b.sdp, OFFER); assert.equal(b.session.audio.output.voice, 'maple');
  const [lead, you, bot] = b.session.initial_items;
  assert.equal(lead.role, 'developer'); assert.match(lead.content[0].text, /Invoices/);
  assert.equal(you.content[0].type, 'input_text'); assert.equal(bot.content[0].type, 'output_text');
  assert.ok(!body.includes('hunter2'));
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM voice_calls').all()).includes(TOKEN));
});

test('a drawing in the chat is never handed to the voice to read out', () => {
  const t = V.seed([{ role: 'you', text: 'draw it' }, { role: 'assistant', text: 'Here.\n```mermaid\nflowchart TD\nA-->B\n```\nDone.' }]).map((x: any) => x.content[0].text);
  assert.deepEqual(t, ['draw it', 'Here. I put that in the chat. Done.']);
});
test('briefing covers the ground rules within one append', () => {
  const b = V.briefing('x'.repeat(200));
  assert.ok(b.length <= 1400, String(b.length));
  for (const rule of [/voice of Hermes/, /Delegate to Hermes/, /the language the user speaks/, /short sentences/, /until Hermes reports/, /Never read out passwords/]) assert.match(b, rule);
});

test('an account moved to the newer endpoint gets the briefing back to append', async () => {
  const ga = Response.json({ session: { id: 'sess_1' }, transport: { type: 'webrtc', sdp: ANSWER } });
  const s = setup({ replies: [new Response('GA Live requests must use /backend-api/codex/live/sessions', { status: 400 }), ga] });
  const r = await s.req('session', { sdp: OFFER, topicId: 't:5' });
  assert.equal(r.body.dialect, 'ga'); assert.match(r.body.briefing, /voice of Hermes/); assert.equal(r.body.sdp, ANSWER);
  assert.equal(s.calls[1].init.headers['openai-alpha'], undefined);
  assert.equal(JSON.parse(s.calls[1].init.body).transport.sdp, OFFER);
});

test('upstream failures become plain sentences', async () => {
  const cases: [(Response | Error)[], number, string, RegExp][] = [
    [[new Response('no', { status: 401 })], 503, 'voice_login', /hermes auth/],
    [[new Response('{}', { status: 403 })], 502, 'voice_plan', /did not offer/],
    [[new Response('', { status: 404 }), new Response('', { status: 404 })], 502, 'voice_plan', /did not offer/],
    [[new Response('<html>', { status: 403 })], 502, 'voice_blocked', /blocked/],
    [[Response.json({ error: { type: 'usage_limit_reached', resets_in_seconds: 1800 } }, { status: 429 })], 429, 'voice_limit', /30 minutes/],
    [[new Response('', { status: 429 })], 429, 'voice_limit', /too many/],
    [[new Response('', { status: 503 })], 502, 'voice_down', /trouble/],
    [[new Response('{"new":"shape"}', { status: 200 })], 502, 'voice_changed', /changed/],
    [[new Response(ANSWER, { status: 201 })], 502, 'voice_changed', /changed/],
    [[new Response(null, { status: 302, headers: { location: 'https://elsewhere.test' } })], 502, 'voice_changed', /changed/],
    [[Object.assign(new Error('t'), { name: 'TimeoutError' })], 504, 'voice_timeout', /too long/],
    [[new Error('dns')], 502, 'voice_offline', /internet/],
  ];
  for (const [replies, status, code, words] of cases) {
    const s = setup({ replies }); const r = await s.req('session', { sdp: OFFER, topicId: 't:5' });
    assert.deepEqual([r.status, r.body.code], [status, code]); assert.match(r.body.error, words);
    assert.equal((s.db.prepare('SELECT count(*) n FROM voice_calls').get() as any).n, 0);
  }
});

test('a refused login is tried once more only when Hermes has a newer one', async () => {
  let n = 0;
  const s = setup({ replies: [new Response('', { status: 401 }), legacy()], deps: { credential: async () => ({ token: `t${n++}`, account: 'a', expiresAt: 0 }) } });
  assert.equal((await s.req('session', { sdp: OFFER, topicId: 't:5' })).status, 200);
  assert.deepEqual(s.calls.map((c) => c.init.headers.authorization), ['Bearer t0', 'Bearer t1']);
});

test('session refuses bad input without calling ChatGPT', async () => {
  const s = setup();
  for (const [payload, status] of [[{ sdp: 'hello', topicId: 't:5' }, 400], [{ sdp: OFFER + 'a'.repeat(70_000), topicId: 't:5' }, 413], [{ sdp: OFFER + 'a'.repeat(600_000), topicId: 't:5' }, 413], [{ sdp: OFFER, topicId: 't:9' }, 404], [{ sdp: OFFER, topicId: 't:5', voice: 'marin' }, 400]] as const) assert.equal((await s.req('session', payload)).status, status);
  assert.equal((await setup({ topic: { notesOnly: true } }).req('session', { sdp: OFFER, topicId: 't:5' })).body.code, 'notes_only');
  assert.equal(s.calls.length, 0);
});

test('one live call per device: a second start waits its turn, a later one takes over', async () => {
  let open!: (r: Response) => void;
  const s = setup({ deps: { fetch: (() => new Promise<Response>((ok) => { open = ok; })) as unknown as typeof fetch } });
  const first = s.req('session', { sdp: OFFER, topicId: 't:5' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await s.req('session', { sdp: OFFER, topicId: 't:5' })).body.code, 'call_starting');
  open(legacy()); const old = (await first).body.callId;
  const second = s.req('session', { sdp: OFFER, topicId: 't:5' });
  await new Promise((r) => setTimeout(r, 20)); open(legacy('rtc_two')); const next = (await second).body.callId;
  const say = (callId: string) => s.req('delegate', { callId, topicId: 't:5', itemId: 'i1', text: 'hi' });
  assert.match((await say(old)).body.error, /newer call/); assert.equal((await say(next)).status, 200);
});

test('starting calls in a loop is stopped', async () => {
  const s = setup({ replies: Array.from({ length: 6 }, () => legacy()) });
  for (let i = 0; i < 6; i++) await start(s);
  assert.equal((await s.req('session', { sdp: OFFER, topicId: 't:5' })).body.code, 'too_many');
});

test('delegate sends once per item, as voice, with trimmed context', async () => {
  const s = setup({ replies: [legacy()] }); const callId = await start(s);
  const ask = { callId, topicId: 't:5', itemId: 'item_1', text: ' check sales ', context: 'x'.repeat(9000) + 'END' };
  const [a, b] = await Promise.all([s.req('delegate', ask), s.req('delegate', ask)]);
  const again = await s.req('delegate', ask);
  assert.equal(s.sent.length, 1);
  assert.deepEqual([a.body.clientId, b.body.clientId], [again.body.clientId, again.body.clientId]); assert.equal(again.body.repeat, true);
  const { topicId, input } = s.sent[0];
  assert.equal(topicId, 't:5'); assert.equal(input.via, 'voice'); assert.equal(input.text, 'check sales');
  assert.equal(input.voiceContext.length, 6000); assert.ok(input.voiceContext.endsWith('END'));
  assert.match(input.clientId, /^[\w-]{8,64}$/);
  await s.req('delegate', { ...ask, itemId: 'item_2', context: '' });
  assert.ok(s.sent[1].input.voiceContext, 'an empty context would drop the voice surface');
});

test('a failed delegate can be retried under the same id', async () => {
  let n = 0;
  const s = setup({ replies: [legacy()], send: async (_t, i) => { if (!n++) throw new HttpError(502, 'Hermes is not reachable right now', 'send_failed'); return { clientId: i.clientId, state: 'queued' }; } });
  const callId = await start(s); const ask = { callId, topicId: 't:5', itemId: 'i', text: 'go' };
  assert.equal((await s.req('delegate', ask)).status, 502); assert.equal((await s.req('delegate', ask)).status, 200);
  assert.equal(s.sent[0].input.clientId, s.sent[1].input.clientId);
});

test('delegate is held to the call it came from', async () => {
  const s = setup({ replies: [legacy()] }); const callId = await start(s); const ask = { callId, topicId: 't:5', itemId: 'i', text: 'go' };
  assert.equal((await s.req('delegate', { ...ask, topicId: 't:6' })).body.code, 'wrong_topic');
  assert.equal((await s.req('delegate', { ...ask, text: ' ' })).body.code, 'empty');
  assert.equal((await s.req('delegate', { ...ask, itemId: '' })).body.code, 'bad_id');
  s.as('d2'); assert.equal((await s.req('delegate', ask)).status, 404); s.as('d1');
  await s.req('end', { callId, seconds: 1, transcript: [] });
  assert.equal((await s.req('delegate', ask)).body.code, 'call_over');
  assert.equal(s.sent.length, 0);
});

test('end stores the record once and never invents a longer call', async () => {
  const s = setup({ replies: [legacy()] }); const callId = await start(s);
  s.db.prepare('UPDATE voice_calls SET started_at=started_at-90000').run();
  const transcript = [{ role: 'user', text: 'hello' }, { role: 'assistant', text: 'ya, my password: abc123' }, { role: 'assistant', text: ' ' }];
  await s.req('end', { callId, seconds: 60, transcript }); await s.req('end', { callId, seconds: 99999, transcript: [] });
  const row = s.db.prepare('SELECT * FROM voice_calls').get() as any;
  assert.equal(row.state, 'ended'); assert.ok(row.seconds >= 60 && row.seconds <= 92, String(row.seconds));
  assert.deepEqual(JSON.parse(row.transcript), [{ role: 'you', text: 'hello' }, { role: 'assistant', text: 'ya, my password: [hidden]' }]);
  assert.deepEqual(s.audits, ['voice_start', 'voice_end']);
});

test('transcribe uses ChatGPT, says so, and keeps nothing', async () => {
  const s = setup({ replies: [Response.json({ text: ' hello boss ' })] });
  const r = await s.req('transcribe', recording());
  assert.equal(r.body.text, 'hello boss'); assert.equal(r.body.engine, 'chatgpt'); assert.equal(r.body.fellBack, false);
  const f = s.calls[0].init.body.get('file') as File; assert.equal(f.name, 'codex.wav'); assert.equal(f.type, 'audio/wav');
  assert.deepEqual(uploads(), []);
});

test('transcribe falls back to the computer, or goes straight there when chosen', async () => {
  const s = setup({ replies: [new Response('{}', { status: 415 })] });
  assert.deepEqual((({ text, engine, fellBack }) => ({ text, engine, fellBack }))((await s.req('transcribe', recording())).body), { text: 'dari mac', engine: 'local', fellBack: true });
  const local = setup({ transcriber: 'local' });
  assert.equal((await local.req('transcribe', recording())).body.engine, 'local'); assert.equal(local.calls.length, 0);
});

test('transcribe failures are explained', async () => {
  const dead = setup({ replies: [new Response('', { status: 500 })], deps: { local: async () => { throw new Error('x'); } } });
  assert.match((await dead.req('transcribe', recording())).body.error, /^Neither ChatGPT nor the computer could turn/);
  const own = setup({ transcriber: 'local', deps: { local: async () => { throw new Error('x'); } } });
  assert.match((await own.req('transcribe', recording())).body.error, /^The computer could not turn/);
  const s = setup({ replies: [Response.json({ error: { code: 'audio_too_short' } }, { status: 400 }), Response.json({ text: '' })] });
  assert.equal((await s.req('transcribe', recording())).body.code, 'too_short');
  assert.equal((await s.req('transcribe', recording())).body.code, 'no_speech');
  assert.equal((await s.req('transcribe', recording(Buffer.from('not audio at all')))).body.code, 'bad_format');
  assert.equal((await s.req('transcribe', new FormData())).status, 400);
  assert.equal((await s.req('transcribe', recording(Buffer.concat([WAV, Buffer.alloc(26 * 1024 * 1024)])))).status, 413);
});

test('formats are read from the bytes', () => {
  assert.equal(V.sniff(WAV)?.ext, 'wav');
  assert.equal(V.sniff(Buffer.from('\0\0\0\x1cftypisom'))?.mime, 'audio/mp4');
  assert.equal(V.sniff(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))?.ext, 'webm');
  assert.equal(V.sniff(Buffer.from('')), null);
});

test('status names the engine that will answer', async () => {
  assert.deepEqual((await setup().req('status')).body.transcribe, { ready: true, engine: 'chatgpt', reason: null });
  const out = (await setup({ deps: { credential: async () => { throw new HttpError(503, 'Login needs renewing', 'voice_login'); } } }).req('status')).body;
  assert.equal(out.live.ready, false); assert.match(out.live.reason, /renewing/); assert.equal(out.transcribe.engine, 'local');
});

test('the login is held in memory until shortly before it expires', async () => {
  let now = 1_000_000_000_000; const modes: string[] = [];
  const get = V.createCredentials(async (m) => { modes.push(m); return { token: `t${modes.length}`, account: 'a', exp: now / 1000 + 3600 }; }, () => now);
  const [a, b] = await Promise.all([get('use'), get('use')]); await get('peek');
  assert.equal(a.token, b.token); assert.equal(modes.length, 1);
  now += 56 * 60_000; assert.equal((await get('use')).token, 't2');
  assert.equal((await get('use', 't2')).token, 't3'); assert.equal((await get('use', 'older')).token, 't3');
  await assert.rejects(V.createCredentials(async () => ({ token: null }))('use') as Promise<Credential>, /hermes auth/);
});

const { program } = await import('../server/system.ts');
// Tried, not only found: Windows has a python3 that does nothing but open its shop.
const PY = ['/usr/bin/python3', program('python3'), program('python')].find((p) => p && spawnSync(p, ['-c', '']).status === 0); const needs = { skip: PY ? false : 'needs Python' };
test('helper runs give one JSON answer, stop on time and never quote their output', needs, async () => {
  const py = PY!;
  assert.deepEqual(await V.runPython(py, 'import json,sys; print(json.dumps(sys.argv[1:]))', ['a'], 10_000), ['a']);
  await assert.rejects(V.runPython(py, 'print("secret-bearer-value")', [], 10_000), (e: Error) => !e.message.includes('secret'));
  await assert.rejects(V.runPython(py, 'import time; time.sleep(30)', [], 300), /timed out/);
});

test('Hermes is asked to refresh only for real use of an expiring login', needs, async () => {
  const root = fs.mkdtempSync(path.join(DATA, 'hermes-')); fs.mkdirSync(path.join(root, 'hermes_cli'));
  fs.writeFileSync(path.join(root, 'hermes_cli/__init__.py'), '');
  fs.writeFileSync(path.join(root, 'hermes_cli/auth_constants.py'), `import json
class AuthError(Exception):
    relogin_required = False
def _decode_jwt_claims(t): return json.loads(t) if t else {}
`);
  const ask = (mode: string, left: number, refreshed: string) => {
    fs.writeFileSync(path.join(root, 'hermes_cli/auth_codex.py'), `import json, time
from hermes_cli.auth_constants import AuthError
print("noise on stdout")
def tok(left, who): return json.dumps({"exp": time.time() + left, "who": who, "https://api.openai.com/auth": {"chatgpt_account_id": "a"}})
def resolve_codex_runtime_credentials(read_only=False):
    if read_only: return {"api_key": tok(${left}, "stored")}
    ${refreshed}
`);
    return V.runPython(PY!, V.CREDENTIAL_PY, [root, mode], 10_000).then((r) => (r.token ? JSON.parse(r.token).who : r));
  };
  const fresh = 'return {"api_key": tok(9999, "refreshed")}'; const down = 'raise AuthError()';
  assert.equal(await ask('use', 9999, 'raise SystemExit(3)'), 'stored');
  assert.equal(await ask('peek', -10, 'raise SystemExit(3)'), 'stored');
  assert.equal(await ask('use', 100, fresh), 'refreshed');
  assert.equal(await ask('use', 100, down), 'stored');
  assert.deepEqual(await ask('use', -10, down), { token: null, again: true });
  await assert.rejects(V.createCredentials(async () => ({ token: null, again: true }))('use'), /few minutes/);
});

test('the live environment is the one the install points at', () => {
  const home = fs.mkdtempSync(path.join(DATA, 'home-')); const venv = path.join(home, 'installs/x/environments/y/venv');
  assert.equal(V.hermesPython(home), null);
  const bin = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'); fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.writeFileSync(bin, '');
  fs.writeFileSync(path.join(home, 'installs/x/facts.json'), JSON.stringify({ packages: { venv: { environment: venv } } }));
  assert.equal(V.hermesPython(home), bin);
});
