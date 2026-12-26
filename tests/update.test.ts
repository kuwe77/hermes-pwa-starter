import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { complete } from '../bin/parts.ts';
import { apart } from '../bin/service.ts';
import { HttpError } from '../server/cards.ts';
import { cloned, fetchVersion, forward, going, newest, readRun, runFile, versionOf, way, writeRun, type Run } from '../server/release.ts';
import { register } from '../server/update.ts';
import { later, latest, news, parts } from '../shared/update.ts';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-upd-')); after(() => clear(root));
test('a version is three numbers, and later means later', () => {
  assert.ok(later('0.10.0', '0.9.9')); assert.ok(later('1.0.0', '0.99.99')); assert.ok(!later('0.2.0', '0.2.0')); assert.ok(!later('0.1.9', '0.2.0')); assert.ok(!later('soon', '0.1.0')); assert.ok(!later('1.0.0-beta', '0.1.0'));
  assert.equal(latest('a\trefs/tags/v0.9.0\nb\trefs/tags/v0.10.0\nc\trefs/tags/v1.0.0-beta\nd\trefs/tags/5.0.0\ne\trefs/tags/v0.3.0\n'), '0.10.0'); assert.equal(latest(''), null); assert.equal(latest('a\trefs/tags/v1.0.0;rm\n'), null);
});
test('what is new is everything after the version they have, newest first', () => {
  const log = '# What is new\n\nWords.\n\n## 0.4.0\r\n\r\n- Four\r\n- More\r\n\r\n## v0.3.0 (January)\n\n- Three\nnot a point\n\n## 0.2.0\n\n- Two\n\n## Later\n\n- No\n';
  assert.deepEqual(news(log, '0.2.0', '0.4.0'), [{ version: '0.4.0', items: ['Four', 'More'] }, { version: '0.3.0', items: ['Three'] }]); assert.deepEqual(news(log, '0.2.0', '0.3.0').map((n) => n.version), ['0.3.0']); assert.deepEqual(news('', '0.1.0', '0.2.0'), []);
});
test('this version has its own words in CHANGELOG.md, and one number everywhere', () => {
  const app = path.join(import.meta.dirname, '..'); const v = versionOf(app); assert.ok(parts(v)); const log = fs.readFileSync(path.join(app, 'CHANGELOG.md'), 'utf8'); assert.equal(/^## (\S+)/m.exec(log)![1], v); assert.ok(news(log, '0.0.0', v)[0].items.length);
  const lock = JSON.parse(fs.readFileSync(path.join(app, 'package-lock.json'), 'utf8')); assert.deepEqual([lock.version, lock.packages[''].version], [v, v]);
});

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/** A project with some versions, and a copy of its first one. */
function project(name: string) {
  const src = path.join(root, name, 'src'); const app = path.join(root, name, 'a copy'); fs.mkdirSync(src, { recursive: true }); git(src, 'init', '-q', '-b', 'main');
  const release = (v: string, more: object = {}, tag = true) => { fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ version: v, ...more })); fs.writeFileSync(path.join(src, 'CHANGELOG.md'), `# New\n\n## ${v}\n\n- Words of ${v}\n`); git(src, 'add', '-A'); git(src, 'commit', '-qm', v); if (tag) git(src, 'tag', `v${v}`); return git(src, 'rev-parse', 'HEAD'); };
  release('0.2.0'); git(root, 'clone', '-q', src, app); return { src, app, release };
}
test('Git: a version can be put in place unless that would lose something', async () => {
  const { src, app, release } = project('ways'); assert.equal(await cloned(app), true); assert.equal(await newest(app), '0.2.0');
  release('0.3.0-work', {}, false); assert.equal(await newest(app), '0.2.0', 'what is only pushed is not offered');
  const three = release('0.3.0'); assert.equal(await newest(app), '0.3.0'); await fetchVersion(app, '0.3.0'); assert.deepEqual(await way(app, '0.3.0'), { to: three }); assert.equal(git(app, 'tag'), 'v0.2.0', 'their own tags are left alone'); assert.equal(versionOf(app), '0.2.0');
  fs.writeFileSync(path.join(app, 'mine.txt'), 'x'); assert.deepEqual(await way(app, '0.3.0'), { to: three }, 'a file of their own beside it is no trouble');
  fs.appendFileSync(path.join(app, 'package.json'), '\n'); assert.deepEqual(await way(app, '0.3.0'), { no: 'changed' }); git(app, 'checkout', '-q', 'package.json');
  release('0.4.0', { engines: { node: '>=99' } }); await fetchVersion(app, '0.4.0'); assert.deepEqual(await way(app, '0.4.0'), { no: 'node' });
  // Fetched by hand, past the version, and not installed yet.
  release('0.4.0', {}, false); git(app, 'pull', '-q'); assert.deepEqual(await way(app, '0.3.0'), { to: git(app, 'rev-parse', 'HEAD') });
  const own = project('own'); fs.writeFileSync(path.join(own.app, 'more.ts'), ''); git(own.app, 'add', '-A'); git(own.app, 'commit', '-qm', 'mine'); own.release('0.3.0'); await fetchVersion(own.app, '0.3.0'); assert.deepEqual(await way(own.app, '0.3.0'), { no: 'changed' }, 'a commit of their own');
  const inside = path.join(src, 'inside'); fs.mkdirSync(inside); assert.equal(await cloned(inside), false, 'a folder in someone’s repository is not a clone');
  const thin = path.join(root, 'thin'); git(root, 'clone', '-q', '--depth', '1', '-b', 'v0.2.0', `file://${src}`, thin); await fetchVersion(thin, '0.3.0'); assert.deepEqual(await way(thin, '0.3.0'), { to: three }, 'a clone without its history');
});

test('a running update is believed only while it runs', () => {
  const data = path.join(root, 'run'); fs.mkdirSync(data); const r: Run = { state: 'running', step: 'try', from: '0.2.0', to: '0.3.0', at: Date.now(), pid: process.pid }; assert.equal(readRun(data), null);
  writeRun(data, r); assert.deepEqual(readRun(data), r); if (process.platform !== 'win32') assert.equal(fs.statSync(runFile(data)).mode & 0o777, 0o600);
  assert.equal(going(r), true); assert.equal(going({ ...r, pid: 2 ** 30 }), false, 'that program is gone'); assert.equal(going({ ...r, at: Date.now() - 2 * 3_600_000 }), false, 'the number may belong to another program by now');
  assert.equal(going({ ...r, pid: 0 }), true, 'asked for just now'); assert.equal(going({ ...r, pid: 0, at: Date.now() - 100_000 }), false, 'it never began'); assert.equal(going({ ...r, state: 'done' }), false); fs.writeFileSync(runFile(data), 'half a fi'); assert.equal(readRun(data), null);
});

function app(name: string) {
  const p = project(name); const data = path.join(root, name, 'data'); fs.mkdirSync(data); const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE kv(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const x = { ...p, data, launched: [] as string[], events: [] as any[], sent: [] as any[], installed: true, put: null as string | null, refuse: false }; const web = new Hono<any>(); web.onError((e, c) => c.json({ error: e.message }, (e as HttpError).status as 409));
  const ctx: any = { db, bus: { emit: (e: any) => x.events.push(e) }, settings: { get: () => ({ updates: true }) }, audit() {}, topics: { fromDeliver: () => 'dm', send: async (id: string, m: any) => { x.sent.push([id, m]); } } };
  const make = () => register(web, ctx, { app: p.app, data, installed: () => x.installed, version: () => x.put, launch: (v) => { if (x.refuse) throw new Error('no'); x.launched.push(v); } }); make();
  const call = async (path: string, json?: object) => { const r = await web.request(path, json ? { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } } : undefined); return { status: r.status, j: await r.json() as any }; };
  /** The app after a restart. */ const again = async () => { const w = new Hono<any>(); register(w, ctx, { app: p.app, data, installed: () => x.installed, version: () => x.put, launch() {} }); return (await (await w.request('/api/update')).json()) as any; };
  return { ...x, x, call, again };
}
test('the page finds a version, starts it once, and says how it ended', async () => {
  const { x, call, release, data } = app('page'); assert.deepEqual((await call('/api/update')).j, { version: '0.2.0', next: null, no: null, checkedAt: null, trouble: null, run: null });
  release('0.3.0'); const found = (await call('/api/update/look', {})).j; assert.deepEqual(found.next, { version: '0.3.0', news: [{ version: '0.3.0', items: ['Words of 0.3.0'] }] }); assert.equal(found.no, null); assert.deepEqual(x.events, [{ type: 'update', version: '0.3.0' }]);
  for (const version of ['0.9.0', 'v0.3.0', '--upload-pack=x', null, ['0.3.0']]) assert.equal((await call('/api/update', { version })).status, 409); assert.deepEqual(x.launched, [], 'only the version that was shown');
  const [a, b] = await Promise.all([call('/api/update', { version: '0.3.0' }), call('/api/update', { version: '0.3.0' })]); assert.deepEqual([a.status, b.status, x.launched], [200, 200, ['0.3.0']], 'two taps, one update'); assert.deepEqual(b.j.run, { state: 'running', step: 'get', to: '0.3.0' });
  writeRun(data, { ...readRun(data)!, state: 'failed', pid: 1, text: 'It did not run.' }); const bad = (await call('/api/update')).j; assert.equal(bad.run.text, 'It did not run.'); assert.equal(bad.next.version, '0.3.0', 'it can be tried again');
  assert.equal((await call('/api/update/ask', {})).j.topicId, 'dm'); assert.match(x.sent[0][1].text, /why version 0\.3\.0 could not[\s\S]*update\.log[\s\S]*Only look at first[\s\S]*wait for my OK/); assert.equal(x.sent[0][1].asked, true);
  x.refuse = true; assert.match((await call('/api/update', { version: '0.3.0' })).j.run.text, /did not let the app start/);
});
test('it does not touch an app they changed, or one it cannot restart, and points to Hermes', async () => {
  const { x, call, release, app: dir } = app('changed'); release('0.3.0'); fs.appendFileSync(path.join(dir, 'package.json'), '\n');
  const p = (await call('/api/update/look', {})).j; assert.match(p.no.text, /changed the app/); assert.equal(p.no.ask, true); assert.equal((await call('/api/update', { version: '0.3.0' })).status, 409); assert.deepEqual(x.launched, []);
  await call('/api/update/ask', {}); assert.match(x.sent[0][1].text, /could not do it: You, or Hermes, changed[\s\S]*Do not throw anything of mine away[\s\S]*npm run app:update/); x.installed = false; assert.match((await call('/api/update')).j.no.text, /in the background/);
});
test('without a connection it says so and keeps what it knew', async () => {
  const { call, release, src } = app('offline'); release('0.3.0'); await call('/api/update/look', {}); fs.renameSync(src, `${src}.gone`); const p = (await call('/api/update/look', {})).j; assert.match(p.trouble, /Could not look/); assert.equal(p.next.version, '0.3.0');
});

test('a version that was seen but could not be fetched does not replace the one that was', async () => {
  const { call, release, src } = app('half'); release('0.3.0'); await call('/api/update/look', {}); release('0.4.0');
  const at = git(src, 'rev-parse', 'v0.4.0:package.json'); const f = path.join(src, '.git/objects', at.slice(0, 2), at.slice(2)); fs.chmodSync(f, 0o600); fs.rmSync(f);
  const p = (await call('/api/update/look', {})).j; assert.match(p.trouble, /Could not look/); assert.equal(p.next.version, '0.3.0'); assert.equal(p.no, null, 'and that one can still be put in place');
});
test('what was pulled by hand, or cut off, is finished by the button', async () => {
  const { x, call, release, again, app: dir, data } = app('pulled'); release('0.3.0'); await call('/api/update/look', {}); git(dir, 'pull', '-q'); x.put = '0.2.0';
  const p = await again(); assert.equal(p.version, '0.2.0'); assert.equal(p.next.version, '0.3.0'); assert.equal(p.no, null);
  writeRun(data, { state: 'running', step: 'switch', from: '0.2.0', to: '0.3.0', at: Date.now(), pid: 2 ** 30 }); assert.equal((await again()).run.state, 'failed'); x.put = '0.3.0'; const q = await again(); assert.equal(q.run.state, 'done', 'only the last words were missing'); assert.equal(q.next, null);
  writeRun(data, { state: 'running', step: 'try', from: '0.2.0', to: '0.3.0', at: Date.now(), pid: process.pid }); assert.equal((await call('/api/update/ask', {})).status, 409, 'Hermes does not work in the folder during an update'); assert.deepEqual(x.sent, []);
});
test('files that cannot all be written are put back as they were', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
  const { src, app: dir, release } = project('stuck'); for (const d of ['a', 'z']) { fs.mkdirSync(path.join(src, d)); fs.writeFileSync(path.join(src, d, 'f'), 'old'); } release('0.2.1'); git(dir, 'pull', '-q');
  for (const d of ['a', 'z']) fs.writeFileSync(path.join(src, d, 'f'), 'new'); fs.writeFileSync(path.join(src, 'a', 'more'), 'new'); const to = release('0.3.0'); await fetchVersion(dir, '0.3.0'); const head = git(dir, 'rev-parse', 'HEAD'); fs.writeFileSync(path.join(dir, 'mine'), 'x');
  fs.chmodSync(path.join(dir, 'z'), 0o500); try { await assert.rejects(forward(dir, head, to), (e: any) => e.clean === true); } finally { fs.chmodSync(path.join(dir, 'z'), 0o700); }
  assert.equal(git(dir, 'rev-parse', 'HEAD'), head); assert.equal(git(dir, 'status', '--porcelain'), '?? mine'); assert.equal(fs.readFileSync(path.join(dir, 'a', 'f'), 'utf8'), 'old'); await forward(dir, head, to); assert.equal(versionOf(dir), '0.3.0');
});

test('its packages are complete only in the versions it asks for', () => {
  const d = path.join(root, 'mods'); const at = path.join(d, 'node_modules'); fs.mkdirSync(path.join(at, 'a'), { recursive: true }); fs.writeFileSync(path.join(at, 'a/package.json'), '{}'); const lock = path.join(d, 'package-lock.json');
  const put = (f: string, packages: object) => fs.writeFileSync(f, JSON.stringify({ packages })); put(path.join(at, '.package-lock.json'), { 'node_modules/a': { version: '1.0.0' } });
  put(lock, { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/b': { version: '1.0.0', optional: true } }); assert.equal(complete(lock, at), true); put(lock, { 'node_modules/a': { version: '1.0.1' } }); assert.equal(complete(lock, at), false); put(lock, { 'node_modules/c': { version: '1.0.0' } }); assert.equal(complete(lock, at), false); assert.equal(complete(lock, path.join(d, 'none')), false);
});
test('Linux: the update gets a unit of its own, so stopping the app does not stop it', { skip: process.platform === 'win32' }, () => {
  const seen: any[] = []; apart('/opt/no$de/bin/node', ['bin/run.mjs', 'update', '0.3.0'], '/home/sam/a $b', { HOME: '/home/sam' }, 'linux', ((...a: any[]) => { seen.push(a); return ''; }) as any);
  const [bin, args] = seen[0]; assert.equal(bin, 'systemd-run'); assert.ok(args.includes('--working-directory=/home/sam/a $b')); assert.ok(args.includes('--setenv=HOME=/home/sam')); assert.deepEqual(args.slice(args.indexOf('--')), ['--', '/opt/no$$de/bin/node', 'bin/run.mjs', 'update', '0.3.0']); assert.equal(args.includes('--user'), process.getuid!() !== 0);
});
