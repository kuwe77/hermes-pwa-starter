/** The code Hermes gives in Telegram (plugin/hermes-pwa, Python) must be one this app (TypeScript) takes. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import type { Env } from '../server/ctx.ts';
import { createAuth } from '../server/auth.ts';
import { openStore } from '../server/db.ts';
import { HttpError } from '../server/cards.ts';
import { clear } from './clear.ts';

const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import sys;sys.exit(sys.version_info<(3,9))']).status === 0); const skip = python ? false : 'needs Python';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-signin-')); after(() => { door.close(); db.close(); clear(data); });
const door = net.createServer((s) => s.end()); await new Promise<void>((ok) => door.listen(0, '127.0.0.1', ok)); const port = (door.address() as net.AddressInfo).port;
const own = (o: object = {}) => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ origin: 'https://m.t.ts.net:8447', port, telegram: { userId: '42' }, ...o }));
const db = openStore(path.join(data, 'app.db')); const app = new Hono<Env>(); app.onError((e, c) => c.json({}, (e instanceof HttpError ? e.status : 500) as 400)); createAuth(db, () => {}).register(app);
const enter = async (code: string) => (await app.request('http://localhost:9140/api/auth/pair', { method: 'POST', headers: { host: 'localhost:9140', origin: 'http://localhost:9140', 'content-type': 'application/json' }, body: JSON.stringify({ code }) })).status;

/** Loads the plugin the way Hermes does, with a stand-in for Hermes, and sends it /pwa. */
const PY = `import importlib.util, json, sys, types
s = importlib.util.spec_from_file_location("p", sys.argv[1], submodule_search_locations=[sys.argv[1][:-len("__init__.py")]]); m = importlib.util.module_from_spec(s); sys.modules["p"] = m; s.loader.exec_module(m)
a = json.loads(sys.argv[2]); got = {}
class Ctx:
    def get_config(self, k, default=None): return a["config"].get(k, default)
    def register_command(self, n, f, **k): got[n] = f
    def register_tool(self, name, handler, **k): got[name] = handler
    def in_delegated_child(self, include_subprocesses=False): return a.get("child", False)
    def fork_origin(self): return ""
    def turn_origin(self): return a.get("origin")
    def register_rpc(self, *x): pass
    def register_hook(self, *x): pass
if a.get("tool"):
    g = types.ModuleType("gateway"); g.__path__ = []; c = types.ModuleType("gateway.session_context"); sys.modules.update({"gateway": g, "gateway.session_context": c})
    c.bound_session_env = lambda n: {"HERMES_SESSION_PLATFORM": a["platform"], "HERMES_SESSION_CHAT_TYPE": a["chat"], "HERMES_SESSION_ACTOR_ID": a["user"], "HERMES_CRON_SESSION": a.get("cron", "")}[n]
m.register(Ctx())
sys.stdout.reconfigure(encoding="utf-8")
print(got["hermes_pwa_sign_in"](a.get("args")) if "tool" in a else got["pwa"](a.get("args") or "", source=types.SimpleNamespace(platform=types.SimpleNamespace(value=a["platform"]), chat_type=a["chat"], user_id=a["user"])))`;
const ask = (o: { platform?: string; chat?: string; user?: string; config?: object; tool?: boolean; args?: unknown; cron?: string; child?: boolean; origin?: string } = {}) => { const r = spawnSync(python!, ['-B', '-c', PY, path.join(import.meta.dirname, '../plugin/hermes-pwa/__init__.py'), JSON.stringify({ platform: 'telegram', chat: 'dm', user: '42', config: { data_dir: data }, ...o })], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const codeIn = (t: string) => /`([0-9A-Z]{4}-[0-9A-Z]{4})`/.exec(t)?.[1];

test('/pwa in the direct chat answers with the address and a code that signs in once', { skip }, async () => {
  own(); const said = ask(); assert.match(said, /https:\/\/m\.t\.ts\.net:8447/); const code = codeIn(said)!; assert.ok(code, said);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM pairing').all()).includes(code.replace('-', '')), 'only its fingerprint is stored');
  assert.equal(await enter(code), 200); assert.equal(await enter(code), 400);
  const first = codeIn(ask())!; const second = codeIn(ask())!; assert.equal(await enter(first), 400, 'a newer code replaces it'); assert.equal(await enter(second), 200);
});
test('nobody else gets a code, and it is never sent where others can read it', { skip }, () => {
  own(); const none = (o: object, why: RegExp) => { const t = ask(o); assert.equal(codeIn(t), undefined, t); assert.match(t, why); assert.doesNotMatch(t, /ts\.net/); };
  const n = () => (db.prepare('SELECT count(*) n FROM pairing WHERE used_at IS NULL').get() as { n: number }).n; const before = n();
  none({ user: '43' }, /Only the owner/); none({ user: '' }, /Only the owner/); for (const chat of ['group', 'forum', 'channel', 'thread', '']) none({ chat }, /direct Telegram chat/); none({ platform: 'discord' }, /direct Telegram chat/);
  none({ config: { data_dir: data, owner_id: '7' } }, /Only the owner/); own({ telegram: { userId: '' } }); none({}, /My Telegram id is 42\./); own({ telegram: null }); none({}, /My Telegram id is/); assert.equal(n(), before);
});
test('asked in their own words, the owner gets the same code, and nobody else does', { skip }, async () => {
  own(); const said = ask({ tool: true }); assert.match(said, /https:\/\/m\.t\.ts\.net:8447/); assert.equal(await enter(codeIn(said)!), 200);
  for (const o of [{ user: '43' }, { user: '' }, { chat: 'group' }, { platform: 'discord' }, { cron: '1' }, { child: true }, { origin: 'process_notification' }]) { const t = ask({ tool: true, ...o }); assert.equal(codeIn(t), undefined, t); assert.doesNotMatch(t, /ts\.net/); }
  assert.match(ask({ tool: false }), /cannot tell who is asking/); // a Hermes that does not say who it is
});
test('with the same Tailscale account the answer is the address and one tap, and a code only when they want one', { skip }, async () => {
  const note = path.join(data, 'installed.json'); fs.writeFileSync(note, JSON.stringify({ login: 'sam@example.com' })); own(); const n = () => (db.prepare('SELECT count(*) n FROM pairing').get() as { n: number }).n; const before = n();
  for (const o of [{}, { tool: true }, { tool: true, args: { code: false } }, { args: 'please' }]) { const t = ask(o); assert.match(t, /https:\/\/m\.t\.ts\.net:8447/); assert.match(t, /tailscale\.com\/download/); assert.match(t, /sam@example\.com/); assert.match(t, /tap Sign in with Tailscale/); assert.equal(codeIn(t), undefined); } assert.equal(n(), before, 'and no code is made');
  for (const o of [{ args: 'code' }, { args: ' Kod ' }, { tool: true, args: { code: true } }]) assert.equal(await enter(codeIn(ask(o))!), 200);
  for (const o of [{ user: '43' }, { chat: 'group' }, { user: '43', args: 'code' }]) assert.doesNotMatch(ask(o), /ts\.net|sam@/);
  own({ tailscaleSignIn: false }); assert.ok(codeIn(ask())); fs.rmSync(note);
});
test('when the app is not ready, it says so and makes nothing', { skip }, () => {
  const empty = path.join(data, 'none'); fs.mkdirSync(empty); assert.match(ask({ config: { data_dir: empty } }), /not set up/); assert.deepEqual(fs.readdirSync(empty), []);
  own({ origin: '' }); assert.match(ask(), /no address yet/); own({ port: 1 }); assert.match(ask(), /not running/); fs.writeFileSync(path.join(data, 'config.json'), '{'); assert.match(ask(), /could not be read/);
});
