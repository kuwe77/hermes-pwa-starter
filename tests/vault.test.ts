import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';

// Hermes' real code on an empty vault of its own in a temp folder. Their vault is never opened.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-vault-')); const agent = path.join(os.homedir(), '.hermes', 'hermes-agent');
process.env.HERMES_HOME = path.join(root, 'hermes'); process.env.HERMES_PWA_DATA = path.join(root, 'data'); process.env.HERMES_AGENT_DIR = agent; fs.mkdirSync(process.env.HERMES_HOME, { recursive: true });
// Only the packages Hermes already installed are shared, and nothing here may install more.
const packages = path.join(os.homedir(), '.hermes', 'installs'); if (fs.existsSync(packages)) fs.symlinkSync(packages, path.join(process.env.HERMES_HOME, 'installs'));
const { HttpError } = await import('../server/cards.ts'); const v = await import('../server/vault.ts');
test.after(() => { fs.rmSync(path.join(process.env.HERMES_HOME!, 'installs'), { force: true }); fs.rmSync(root, { recursive: true, force: true }); });

const notes: string[] = []; const app = new Hono<any>();
app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message }, e.status as 400) : c.json({ error: String(e) }, 500)));
v.register(app, { audit: (_d: unknown, a: string, x?: string) => { notes.push(`${a} ${x}`); } } as any);
const call = async (method: string, url: string, json?: object) => { const r = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: json && JSON.stringify(json) }); const text = await r.text(); return { status: r.status, text, json: JSON.parse(text) }; };
const PASS = ' p4ss "word" \\ é '; const SEED = 'JBSWY3DPEHPK3PXP'; const skip = !fs.existsSync(path.join(agent, 'agent', 'vault_store.py')) && 'Hermes is not on this machine';

test('a login is saved, listed, changed and removed, and its password never comes back', { skip }, async () => {
  assert.deepEqual((await call('GET', '/api/vault')).json, []);
  const add = await call('POST', '/api/vault', { label: 'Gmail', site: 'accounts.google.com/signin?x=1', username: 'me@example.com', password: PASS, code: 'jbsw y3dp ehpk 3pxp', do: 'remove' });
  assert.equal(add.status, 201); assert.deepEqual({ ...add.json, id: '', at: '' }, { id: '', kind: 'login', label: 'Gmail', site: 'https://accounts.google.com', username: 'me@example.com', code: true, at: '', more: '' });
  const url = `/api/vault/${add.json.id}`; const list = await call('GET', '/api/vault'); assert.equal(list.json.length, 1);
  const edit = await call('PATCH', url, { label: 'Google', username: '+60 12-345 6789', code: '' }); assert.equal(edit.json.label, 'Google'); assert.equal(edit.json.code, false); assert.equal(edit.json.site, 'https://accounts.google.com');
  for (const r of [add, list, edit]) for (const s of ['p4ss', SEED, 'jbsw']) assert.ok(!r.text.includes(s));
  // The password they did not touch is still the one they saved, byte for byte.
  const { spawnSync } = await import('node:child_process'); const look = spawnSync(v.python(agent), ['-I', '-c', `import sys;sys.path.insert(0,${JSON.stringify(agent)});import hermes_bootstrap;from agent.vault_store import get_vault_store as g;s=g();print(repr(s.resolve_secret(s.list_items()[0].id)['password']==sys.stdin.read()),s.list_items()[0].identifier_type)`], { input: PASS, env: { HOME: os.homedir(), HERMES_HOME: process.env.HERMES_HOME, HERMES_DISABLE_LAZY_INSTALLS: '1' }, encoding: 'utf8' }); assert.equal(look.stdout.trim(), 'True phone');
  assert.equal((await call('DELETE', url)).status, 200); assert.equal((await call('DELETE', url)).status, 404); assert.deepEqual((await call('GET', '/api/vault')).json, []);
  assert.deepEqual(notes.map((n) => n.split(' ')[0]), ['vault.add', 'vault.edit', 'vault.remove']); assert.ok(!notes.join().includes('p4ss'));
});

test('what cannot be saved is refused in plain words, without repeating what was typed', { skip }, async () => {
  const good = { label: 'A', site: 'a.example', username: 'u', password: PASS };
  for (const [bad, says] of [[{ password: '' }, /Fill in/], [{ site: 'http://a.example' }, /https/], [{ site: 'just words' }, /address of the sign-in page/], [{ site: 'https://u:p4ss@a.example' }, /address of the sign-in page/], [{ code: 'not!a!key!p4ss' }, /code key/], [{ username: 'x\ny' }, /character/], [{ label: 'x'.repeat(200) }, /too long/]] as const) { const r = await call('POST', '/api/vault', { ...good, ...bad }); assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.json.error, says); assert.ok(!r.text.includes('p4ss')); }
  assert.equal((await call('POST', '/api/vault', { ...good, password: 'x'.repeat(30_000) })).status, 413); assert.equal((await call('PATCH', '/api/vault/..%2Fx', { label: 'B' })).status, 404); assert.deepEqual((await call('GET', '/api/vault')).json, []);
});

test('the vault files are private to them', { skip }, async () => { await call('POST', '/api/vault', { label: 'A', site: 'a.example', username: 'u', password: 'p' }); const dir = path.join(process.env.HERMES_HOME!, 'vault'); assert.equal(fs.statSync(dir).mode & 0o077, 0); for (const f of ['vault.key', 'vault.json.enc']) assert.equal(fs.statSync(path.join(dir, f)).mode & 0o077, 0); });

test('a login sent twice is kept once, and a code key that was cut short is not taken', { skip }, async () => {
  const login = { label: 'Twice', site: 'b.example', username: 'u', password: PASS }; const one = await call('POST', '/api/vault', login); const two = await call('POST', '/api/vault', login); assert.equal(two.json.id, one.json.id);
  assert.notEqual((await call('POST', '/api/vault', { ...login, username: 'other' })).json.id, one.json.id); assert.equal((await call('POST', '/api/vault', { ...login, label: 'Cut', code: SEED.slice(0, 14) })).status, 400);
  assert.ok(!(await call('GET', '/api/vault')).json.some((x: any) => x.label === 'Cut'));
});
