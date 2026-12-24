import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import type { Ctx, Env } from '../server/ctx.ts';
import type { FileItem } from '../shared/types.ts';
import { clear } from './clear.ts';

// config.ts reads these once, so they are set before anything of ours is imported.
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'files-test-')));
const home = path.join(root, 'home'); const hermes = path.join(home, '.hermes');
fs.mkdirSync(hermes, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home; process.env.HERMES_HOME = hermes; process.env.HERMES_PWA_DATA = path.join(root, 'data');
after(() => clear(root));

const { Hono } = await import('hono');
const { serve } = await import('@hono/node-server');
const sharp = (await import('sharp')).default;
const { openStore } = await import('../server/db.ts');
const { HttpError } = await import('../server/cards.ts');
const { COOKIE } = await import('../server/auth.ts');
const { PUBLIC_ORIGIN } = await import('../server/config.ts');
const { DM_KEY, routes } = await import('../server/hermes/history.ts');
const F = await import('../server/files.ts');

const NOW = Date.now();
const put = (rel: string, data: string | Buffer, base = hermes) => { const p = path.join(base, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };
const png = (w = 40, color = '#0f766e') => sharp({ create: { width: w, height: 30, channels: 3, background: color } }).png().toBuffer();
const sent = (o: object = {}) => ({ topicId: 't:12', messageId: '1', origin: 'assistant' as const, at: NOW, ...o });

function setup() {
  const db = openStore(':memory:'); const files = F.createFiles(db, { index: false });
  const app = new Hono<Env>();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : (console.error(e), c.json({ error: 'x', code: 'internal' }, 500))));
  const names: Record<string, string> = { 't:12': 'Work', dm: 'Hermes' };
  const ctx = { db, audit() {}, topics: { get: (id: string) => (names[id] ? { id, name: names[id] } : null), list: () => [], touch() {}, fromDeliver: (t: string) => (t.endsWith(':12') ? 't:12' : null) } } as unknown as Ctx;
  files.register(app, ctx);
  const list = async (q = '') => (await (await app.request(`/api/files${q}`)).json()) as { items: FileItem[]; before: number | null };
  return { db, files, app, ctx, list };
}

test('only finished work in known places may be copied', () => {
  const ok = (p: string) => F.allowedPath(p.replace('~', '/Users/z'), '/Users/z', '/Users/z/.hermes');
  for (const p of ['~/.hermes/cache/images/img_1.jpg', '~/.hermes/cache/scratch/a/b.png', '~/.hermes/profiles/quill/workspace/x.pdf', '~/.hermes/creative/a.mp4', '~/Documents/a.pdf', '~/My Videos/renders/x.mp4', '~/Desktop/token usage.png', '~/Projects/app/src/index.ts'])
    assert.equal(ok(p), true, p);
  for (const p of ['/etc/passwd', '/tmp/x.png', '/Users/zz/Documents/a.pdf', '~/x.png', '~/.ssh/id_rsa', '~/.hermes/state.db', '~/.hermes/config.yaml', '~/.hermes/auth.json', '~/.hermes/secrets/a.png', '~/.hermes/private/a.pdf', '~/.hermes/cache/browser/Cookies', '~/.hermes/dashboard/state/auth/x.json', '~/.hermes/dashboard/public/billing/a.png',
    '~/.hermes/cache/scratch/.env', '~/.hermes/cache/scratch/prod.env', '~/.hermes/cache/scratch/config.yaml.bak-1', '~/.hermes/cache/scratch/Auth.JSON', '~/.hermes/profiles/quill/config.yaml', '~/.hermes/profiles/quill/auth.json', '~/Library/Keychains/a.png', '~/Documents/server.pem', '~/Documents/site.KEY', '~/Documents/id_ed25519', '~/Documents/google_token.json', '~/Documents/passwords.txt', '~/Documents/app.sqlite3-wal', '~/Projects/app/.git/config', '~/Projects/app/.env.local', '~/Projects/secrets/x.png', '~/.hermes-pwa/app.db', '~/.config/gh/hosts.png'])
    assert.equal(ok(p), false, p);
});

test('capture copies once, shares identical content and survives the original being swept', async () => {
  const { db, files } = setup();
  const src = put('cache/images/img_0123456789ab.png', await png());
  const id = files.capture(src, sent())!;
  assert.ok(id);
  assert.equal(files.capture(src, sent()), id);
  const again = files.capture(src, sent({ messageId: '2' }))!;
  assert.notEqual(again, id);
  assert.equal(files.storedPath(again), files.storedPath(id));
  if (process.platform !== 'win32') assert.equal(fs.statSync(files.storedPath(id)!).mode & 0o777, 0o600);
  fs.unlinkSync(src);
  assert.equal(files.capture(src, sent()), id);
  assert.ok(files.storedPath(id)!.startsWith(path.join(root, 'data/files')));
  assert.deepEqual({ ...files.media(id), size: 0 }, { fileId: id, kind: 'image', name: 'Photo.png', mime: 'image/png', size: 0 });
  // Mentioned again after the sweep: the earlier copy answers.
  const late = files.capture(src, sent({ messageId: '3' }))!;
  assert.equal(files.storedPath(late), files.storedPath(id));
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT id FROM files WHERE coalesce(orig_path, url)=? AND coalesce(message_id, '')=?").all('a', 'b') as { detail: string }[];
  assert.match(plan[0].detail, /USING INDEX files_once \(<expr>=\? AND <expr>=\?\)/);
  assert.deepEqual(fs.readdirSync(path.join(root, 'data/uploads')), []);
});

test('a missing file is remembered once and picked up when it appears', async () => {
  const { db, files, list } = setup();
  const p = path.join(hermes, 'task-artifacts/report.pdf');
  assert.equal(files.capture(p, sent()), null);
  assert.equal(files.capture(p, sent()), null);
  assert.equal((db.prepare('SELECT count(*) n FROM files').get() as { n: number }).n, 1);
  let [f] = (await list()).items;
  assert.equal(f.missing, true); assert.equal(f.kind, 'document');
  assert.equal(files.media(f.id)?.missing, true); assert.equal(files.storedPath(f.id), null);
  put('task-artifacts/report.pdf', '%PDF-1.7 hello');
  assert.equal(files.capture(p, sent()), f.id);
  [f] = (await list()).items;
  assert.equal(f.missing, false); assert.equal(f.mime, 'application/pdf');
});

test('links to secrets, renamed databases, keys, folders and odd paths are refused', () => {
  const { db, files } = setup();
  const secret = put('.ssh/id_rsa', 'x', home); const link = path.join(hermes, 'cache/scratch/holiday.png');
  fs.mkdirSync(path.dirname(link), { recursive: true }); // Windows asks for a right to make links, which not everyone has.
  let linked = true; const point = (to: string, at: string) => { try { fs.symlinkSync(to, at); } catch (e) { if (process.platform !== 'win32') throw e; linked = false; } }; point(secret, link);
  const linkDir = path.join(home, 'Documents/pics'); fs.mkdirSync(path.dirname(linkDir), { recursive: true }); point(path.dirname(secret), linkDir);
  const made = path.join(root, 'renamed.db'); const d = new DatabaseSync(made); d.exec('CREATE TABLE t(a)'); d.close();
  const bad = [...(linked ? [link, path.join(linkDir, 'id_rsa'), path.join(linkDir, 'gone.png')] : []), put('cache/scratch/photo.jpg', fs.readFileSync(made)), put('cache/scratch/notes.md', '-----BEGIN OPENSSH PRIVATE KEY-----\nabc'), path.join(hermes, 'cache/scratch'), 'cache/scratch/x.png', '/etc/hosts', path.join(hermes, 'cache/images/../../auth.json'), path.join(hermes, 'cache/images/a\0.png')];
  for (const p of bad) assert.equal(files.capture(p, sent()), null, p);
  assert.equal((db.prepare('SELECT count(*) n FROM files').get() as { n: number }).n, 0);
});

test('names and types come from content', () => {
  assert.equal(F.displayName('/x/doc_0a1b2c3d4e5f_CURRENT ACCOUNT - Nov.pdf'), 'CURRENT ACCOUNT - Nov.pdf');
  assert.equal(F.displayName('/x/img_0a1b2c3d4e5f.jpg'), 'Photo.jpg');
  assert.equal(F.displayName('/x/' + 'ab'.repeat(32)), 'File');
  assert.equal(F.displayName('/x/20261222.pdf'), '20261222.pdf');
  assert.equal(F.displayName('/x/doc_plan.pdf'), 'doc_plan.pdf');
  const s = (b: string | Buffer, n: string) => F.sniff(Buffer.from(b as string), n);
  assert.equal(s('<!DOCTYPE html><p>', 'cat.png'), 'text/html');
  assert.equal(s('<?xml version="1.0"?><svg xmlns="x"/>', 'cat.png'), 'image/svg+xml');
  assert.equal(s('# hi', 'a.md'), 'text/markdown');
  assert.equal(s('\0\x01\x02', 'a.md'), 'application/octet-stream');
  assert.equal(s('\0\0\0\x18ftypqt  ', 'a.bin'), 'video/quicktime');
  assert.equal(s('alert(1)', 'a.js'), 'text/plain');
  assert.equal(F.kindOf('text/html', 'a'), 'page'); assert.equal(F.kindOf('application/json', 'flow.excalidraw'), 'diagram');
});

test('ranges', () => {
  assert.deepEqual(F.parseRange('bytes=0-1', 10), { start: 0, end: 1 });
  assert.deepEqual(F.parseRange('bytes=4-', 10), { start: 4, end: 9 });
  assert.deepEqual(F.parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(F.parseRange('bytes=-99', 10), { start: 0, end: 9 });
  assert.deepEqual(F.parseRange('bytes=2-99', 10), { start: 2, end: 9 });
  assert.equal(F.parseRange('bytes=10-', 10), false); assert.equal(F.parseRange('bytes=-0', 10), false);
  for (const h of [undefined, 'bytes=0-1,3-4', 'bytes=5-2', 'items=0-1', 'bytes=-']) assert.equal(F.parseRange(h, 10), null);
});

test('raw over a real socket: ranges, download names, HEAD and caching', async () => {
  const { files, app } = setup();
  const data = Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42', 'latin1'), Buffer.alloc(300_000, 7)]);
  const id = files.capture(put('cache/videos/klip “raya”.mp4', data), sent())!;
  const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/files/${id}/raw`;
  try {
    const full = await fetch(url);
    assert.equal(full.status, 200); assert.equal(full.headers.get('accept-ranges'), 'bytes'); assert.equal(full.headers.get('content-type'), 'video/mp4');
    assert.ok(Buffer.from(await full.arrayBuffer()).equals(data));
    const probe = await fetch(url, { headers: { range: 'bytes=0-1' } });
    assert.equal(probe.status, 206); assert.equal(probe.headers.get('content-range'), `bytes 0-1/${data.length}`); assert.equal(probe.headers.get('content-length'), '2');
    assert.equal((await probe.arrayBuffer()).byteLength, 2);
    const tail = await fetch(url, { headers: { range: 'bytes=300000-' } });
    assert.ok(Buffer.from(await tail.arrayBuffer()).equals(data.subarray(300000)));
    const over = await fetch(url, { headers: { range: 'bytes=999999-' } });
    assert.equal(over.status, 416); assert.equal(over.headers.get('content-range'), `bytes */${data.length}`);
    const etag = full.headers.get('etag')!;
    assert.equal((await fetch(url, { headers: { 'if-none-match': etag } })).status, 304);
    assert.equal((await fetch(url, { headers: { range: 'bytes=0-1', 'if-range': '"old"' } })).status, 200);
    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.headers.get('content-length'), String(data.length));
    const dl = await fetch(url + '?download=1'); await dl.arrayBuffer();
    assert.equal(dl.headers.get('content-disposition'), `attachment; filename="klip _raya_.mp4"; filename*=UTF-8''klip%20%E2%80%9Craya%E2%80%9D.mp4`);
  } finally { server.close(); }
});

test('agent-made pages, drawings and scripts can never act as the app', async () => {
  const { files, app } = setup();
  const raw = async (name: string, text: string) => app.request(`/api/files/${files.capture(put(`artifacts/${name}`, text), sent())}/raw`);
  const page = await raw('a.html', '<html><script>1</script>');
  const csp = page.headers.get('content-security-policy')!;
  assert.match(csp, /^sandbox allow-scripts;/); assert.doesNotMatch(csp, /allow-same-origin|https?:|\*/); assert.match(csp, /connect-src data: blob:/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  for (const n of ['a.svg', 'a.xml', 'a.xhtml']) {
    const r = await raw(n, n === 'a.svg' ? '<svg xmlns="http://www.w3.org/2000/svg"/>' : '<a/>');
    assert.match(r.headers.get('content-security-policy')!, /^sandbox; default-src 'none'/, n);
  }
  assert.equal((await raw('a.js', 'alert(1)')).headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal((await raw('disguise.png', '<html><script>1</script>')).headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match((await raw('a.zip', 'PK\x03\x04')).headers.get('content-disposition')!, /^attachment/);
});

test('listing: topic, kind, search, saved, repeats and paging', async () => {
  const { files, app, list } = setup();
  // Ten files in one message share one time and must not be split across pages.
  for (let i = 0; i < 10; i++) files.capture(put(`artifacts/set/pic ${i}.txt`, `n${i}`), sent({ messageId: '7', at: NOW - 1000 }));
  const pdf = put('artifacts/Invoice 100%.pdf', '%PDF-1.7 a');
  files.capture(pdf, sent({ messageId: '1', at: NOW - 5000 })); const newest = files.capture(pdf, sent({ messageId: '2', at: NOW, topicId: 'dm' }))!;
  const all = await list('?limit=4');
  assert.equal(all.items.length, 11); assert.equal(all.items[0].id, newest); assert.equal(all.items[0].topicName, 'Hermes'); assert.equal(all.before, null);
  assert.equal((await list('?topicId=t:12')).items.length, 11);
  assert.equal((await list('?q=100%25%20invoice')).items.length, 1); assert.equal((await list('?q=_nvoice')).items.length, 0);
  assert.equal((await list('?kind=image,video')).items.length, 0);
  const first = await list('?limit=1'); assert.deepEqual([first.items.length, first.before], [1, NOW]);
  assert.equal((await list(`?limit=1&before=${first.before}`)).items.length, 10);
  const saved = await app.request(`/api/files/${newest}/save`, { method: 'POST', body: '{"saved":true}' });
  assert.equal(((await saved.json()) as FileItem).saved, true);
  files.capture(pdf, sent({ messageId: '3', at: NOW + 5 }));
  assert.equal((await list('?saved=1')).items.length, 1);
  assert.equal((await app.request('/api/files/nope')).status, 404);
});

test('thumbnails and text previews', async () => {
  const { files, app } = setup();
  const img = files.capture(put('cache/images/big.png', await png(900)), sent())!;
  const t = await app.request(`/api/files/${img}/thumb?w=300`);
  assert.equal(t.headers.get('content-type'), 'image/webp');
  assert.equal((await sharp(Buffer.from(await t.arrayBuffer())).metadata()).width, 360);
  const svg = files.capture(put('artifacts/d.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="9" height="9"/></svg>'), sent({ messageId: '2' }))!;
  assert.equal((await app.request(`/api/files/${svg}/thumb`)).status, 200);
  const txt = files.capture(put('artifacts/long.md', 'é'.repeat(250_000)), sent({ messageId: '3' }))!;
  assert.equal((await app.request(`/api/files/${txt}/thumb`)).status, 404);
  const j = (await (await app.request(`/api/files/${txt}/text`)).json()) as { text: string; truncated: boolean };
  assert.equal(j.truncated, true); assert.equal(j.text.length, 204_800); assert.ok(!j.text.includes('\ufffd'));
  assert.equal((await app.request(`/api/files/${img}/text`)).status, 415);
});

const ffmpeg = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', path.join(os.userInfo().homedir, '.local/bin/ffmpeg')].find((f) => fs.existsSync(f));
test('video poster', { skip: !ffmpeg }, async () => {
  const clip = path.join(hermes, 'cache/videos/short.mp4'); fs.mkdirSync(path.dirname(clip), { recursive: true });
  execFileSync(ffmpeg!, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:d=0.5', '-pix_fmt', 'yuv420p', clip]);
  const was = process.env.PATH; process.env.PATH = `${path.dirname(ffmpeg!)}:${was}`;
  try {
    const { files, app } = setup();
    const r = await app.request(`/api/files/${files.capture(clip, sent())}/thumb`);
    assert.equal(r.status, 200); assert.equal((await sharp(Buffer.from(await r.arrayBuffer())).metadata()).width, 320);
  } finally { process.env.PATH = was; }
});

test('upload stores the file and refuses what is too big or empty', async () => {
  const { app, files, list } = setup();
  const send = (file: File, headers = {}) => { const f = new FormData(); f.set('file', file); f.set('topicId', 't:12'); return app.request('/api/files', { method: 'POST', body: f, headers }); };
  const m = (await (await send(new File(['hello'], '../../etc/nota\u202e.txt'))).json()) as { fileId: string; name: string };
  assert.equal(m.name, 'nota.txt'); assert.equal(fs.readFileSync(files.storedPath(m.fileId)!, 'utf8'), 'hello');
  const [i] = (await list()).items; assert.deepEqual([i.origin, i.topicId], ['you', 't:12']);
  assert.equal((await send(new File([''], 'a.txt'))).status, 400);
  assert.equal((await send(new File(['x'], 'a.txt'), { 'content-length': '200000000' })).status, 413);
  assert.equal((await app.request('/api/files', { method: 'POST', body: '{}' })).status, 400);
});

test('share target needs a signed-in device and our own address', async () => {
  const { app, db, files } = setup();
  const add = (id: string, revoked: number | null) => db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?)').run(id, id, createHash('sha256').update(`tok-${id}`).digest('hex'), NOW, NOW, revoked);
  add('good', null); add('gone', NOW);
  const share = async (token: string, headers: Record<string, string> = {}) => {
    const f = new FormData(); f.set('title', 'Resit'); f.set('text', 'Resit'); f.set('url', 'https://x.my/' + '世'.repeat(5000)); f.append('files', new File(['a'], 'a.txt')); f.append('files', new File(['b'], 'b.txt'));
    const r = await app.request('/share', { method: 'POST', body: f, headers: { host: new URL(PUBLIC_ORIGIN).host, 'sec-fetch-site': 'none', cookie: `${COOKIE}=${token}`, ...headers } });
    assert.equal(r.status, 303);
    return new URL(r.headers.get('location')!, 'http://x').searchParams;
  };
  for (const bad of [share('nope'), share('tok-gone'), share('tok-good', { host: 'evil.test' }), share('tok-good', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }), share('tok-good', { 'sec-fetch-site': 'same-site' })]) assert.equal((await bad).get('error'), 'signin');
  assert.equal((db.prepare('SELECT count(*) n FROM files').get() as { n: number }).n, 0);
  const p = await share('tok-good');
  const ids = p.get('ids')!.split(','); assert.equal(ids.length, 2); assert.equal(files.media(ids[0])?.name, 'a.txt');
  assert.match(p.get('text')!, /^Resit\nhttps:/); assert.ok(p.toString().length < 9000);
});

test('links worth keeping, without any that carry a credential', () => {
  const got = F.importantLinks(`Siap: [Deck kelas](https://docs.google.com/presentation/d/abc/edit?usp=sharing). https://sample-notes.vercel.app/hari-2, https://github.com/a/b/pull/4
    https://x.com/a https://files.example.com/Laporan%20Nov.pdf https://claude.ai/public/artifacts/1 https://a.vercel.app/?token=abc https://u:p@b.vercel.app/ https://my-mac.tail0000.ts.net:8443/api/example/poll https://meet.google.com/abc`);
  assert.deepEqual(got.map((l) => [l.kind, l.name]), [['link', 'Deck kelas'], ['page', 'sample-notes.vercel.app/hari-2'], ['link', 'a/b #4'], ['link', 'Laporan Nov.pdf'], ['page', 'claude.ai/public/artifacts/1']]);
});

test('cron documents: only what the run said', () => {
  assert.equal(F.cronOutput('# Cron\n\n## Prompt\nMEDIA:/a.png\n## Response\n\nhi').trim(), 'hi');
  assert.equal(F.cronOutput('# Cron\n\n## Prompt\nfailed'), '');
  assert.equal(F.cronOutput('# Cron\n**Status:** ok\n\n---\n\nout').trim(), 'out');
});

test('finished files in folders and from the other bots are found once, frames and the private bot are not', async () => {
  const at = (p: string, t: number) => { fs.utimesSync(p, t / 1000, t / 1000); return p; };
  for (const d of ['artifacts', 'task-artifacts', 'creative', 'profiles', 'dashboard']) fs.rmSync(path.join(hermes, d), { recursive: true, force: true }); fs.rmSync(path.join(hermes, 'cron'), { recursive: true, force: true });
  const inv = at(put('artifacts/invoices/INV-1.pdf', '%PDF-1.4 one'), NOW - 50_000); put('artifacts/invoices/removed/INV-0.pdf', '%PDF-1.4 gone'); 
  put('artifacts/plan.pdf', '%PDF-1.4 plan'); put('task-artifacts/run/state.json', '{}');
  for (let i = 0; i < 30; i++) put(`creative/film/delivery/f_${String(i).padStart(4, '0')}.png`, `frame ${i}`);
  put('creative/film/delivery/film.mp4', 'final'); put('creative/film/frames/one.png', 'f'); put('creative/film/shot.png', 'work'); put('creative/film/film-v2.mp4', 'v2');
  const bot = (name: string, text: string) => { fs.mkdirSync(path.join(hermes, 'profiles', name), { recursive: true }); const s = new DatabaseSync(path.join(hermes, 'profiles', name, 'state.db')); s.exec('CREATE TABLE messages(id INTEGER PRIMARY KEY, role TEXT, content TEXT, timestamp REAL)'); s.prepare('INSERT INTO messages VALUES(1,?,?,?)').run('assistant', text, NOW / 1000); s.close(); };
  bot('quill', `Siap\nMEDIA:${put('profiles/quill/workspace/quote.pdf', '%PDF-1.4 q')}`); bot('secret', `Siap\nMEDIA:${put('profiles/secret/workspace/hers.pdf', '%PDF-1.4 h')}`);
  const { files, ctx, db, list } = setup(); const names = async () => (await list()).items.map((i) => i.name).sort();
  // Hermes already sent this one in a chat: it keeps that topic.
  files.capture(path.join(hermes, 'artifacts/plan.pdf'), sent({ topicId: 'dm' }));
  await files.indexNow(ctx);
  assert.deepEqual(await names(), ['INV-1.pdf', 'film-v2.mp4', 'film.mp4', 'plan.pdf', 'quote.pdf']);
  const by = Object.fromEntries((await list()).items.map((i) => [i.name, i])); assert.equal(by['INV-1.pdf'].topicId, null); assert.equal(by['INV-1.pdf'].at, NOW - 50_000); assert.equal(by['plan.pdf'].topicId, 'dm');
  const n = () => (db.prepare('SELECT total_changes() n').get() as { n: number }).n; const was = n(); await files.indexNow(ctx); assert.equal(n(), was);
  fs.writeFileSync(inv, '%PDF-1.4 one, corrected'); await files.indexNow(ctx); assert.deepEqual((await names()).filter((x) => x === 'INV-1.pdf').length, 1); assert.equal((await list('?q=INV-1')).items[0].size, 23);
});

test('the background index covers chats and crons, resumes, and does nothing the second time', async () => {
  for (const d of ['artifacts', 'task-artifacts', 'creative', 'profiles', 'dashboard']) fs.rmSync(path.join(hermes, d), { recursive: true, force: true });
  const s = new DatabaseSync(path.join(hermes, 'state.db'));
  s.exec(`CREATE TABLE gateway_routing(scope TEXT, session_key TEXT, entry_json TEXT, updated_at REAL);
    CREATE TABLE sessions(id TEXT PRIMARY KEY, session_key TEXT, started_at REAL);
    CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL, platform_message_id TEXT, _compressed_summary INTEGER DEFAULT 0, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0, display_kind TEXT, display_order INTEGER)`);
  s.prepare('INSERT INTO gateway_routing VALUES(?,?,?,?)').run('', DM_KEY, '{"session_id":"s1"}', 1);
  s.prepare('INSERT INTO gateway_routing VALUES(?,?,?,?)').run('/x/sessions', DM_KEY, '{"session_id":"before-new"}', 0);
  assert.deepEqual(routes().map((r) => r.sessionId), ['s1'], 'the row Hermes wrote last wins');
  s.prepare('INSERT INTO sessions VALUES(?,?,?)').run('s1', DM_KEY, 1); s.prepare('INSERT INTO sessions VALUES(?,?,?)').run('s0', DM_KEY, 0);
  const say = (id: number, sid: string, role: string, text: string, at: number) => s.prepare('INSERT INTO messages(id,session_id,role,content,timestamp,display_order) VALUES(?,?,?,?,?,?)').run(id, sid, role, text, at / 1000, id);
  for (let i = 1; i <= 95; i++) say(i, 's1', 'assistant', `ok ${i}`, i > 30 && i < 80 ? NOW - 150_000 : NOW - 200_000 + i * 1000);
  const deep = put('creative/idx/deep.txt', 'deep'); const old = put('creative/idx/old.txt', 'old');
  say(200, 's0', 'assistant', `Siap\nMEDIA:${old}`, NOW - 900_000);
  s.prepare('UPDATE messages SET content=? WHERE id=2').run(`MEDIA:${deep}\nhttps://sample-notes.vercel.app/a`);
  s.prepare('UPDATE messages SET role=?, content=? WHERE id=3').run('user', `[Image attached at: ${hermes}/cache/images/img_aabbccddeeff.jpg]\nTengok ni`);
  put('cache/images/cron-chart.png', await png());
  const d = new Date(NOW - 60_000); const z = (n: number) => String(n).padStart(2, '0');
  put(`cron/output/job1/${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}.md`, `# Cron Job: x\n\n---\n\nChart: ~/.hermes/cache/images/cron-chart.png.`);
  put('cron/jobs.json', '{"jobs":[{"id":"job1","deliver":"telegram:-1:12"}]}');

  const { files, ctx, db, list } = setup();
  await files.indexNow(ctx);
  const { items } = await list();
  assert.deepEqual(items.map((i) => [i.name, i.origin, i.topicId, i.missing]).sort(), [
    ['Photo.jpg', 'you', 'dm', true], ['cron-chart.png', 'cron', 't:12', false], ['deep.txt', 'assistant', 'dm', false], ['sample-notes.vercel.app/a', 'link', 'dm', false], ['old.txt', 'assistant', 'dm', false],
  ].sort());
  const marks = () => db.prepare('SELECT key, done FROM files_seen ORDER BY key').all().map((m) => ({ ...m })) as { key: string; done: number }[];
  assert.deepEqual(marks().map((m) => m.key), ['cron:job1', 's:s0', 's:s1']); assert.equal(marks()[2].done, 95);
  const writes = () => (db.prepare('SELECT total_changes() n').get() as { n: number }).n;
  const was = writes(); await files.indexNow(ctx); assert.equal(writes(), was);

  // Interrupted half way: carries on after the last row it finished.
  db.exec('DELETE FROM files'); db.exec("UPDATE files_seen SET done=2 WHERE key='s:s1'");
  await files.indexNow(ctx);
  assert.deepEqual((await list()).items.map((i) => i.name), ['Photo.jpg']);
  say(300, 's1', 'assistant', `MEDIA:${put('creative/idx/new.txt', 'new')}`, Date.now());
  await files.indexNow(ctx);
  assert.equal((await list()).items.length, 2);
  s.close();
});

test('a saved diagram is found under diagrams and served as a picture', async () => {
  const { app, list } = setup(); const f = new FormData(); f.set('file', new File(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'], 'Flow.svg', { type: 'image/svg+xml' }));
  const m = (await (await app.request('/api/files', { method: 'POST', body: f })).json()) as any; assert.equal(m.kind, 'image');
  const { items } = await list('?kind=diagram'); assert.deepEqual(items.map((i) => [i.name, i.kind, i.mime]), [['Flow.svg', 'diagram', 'image/svg+xml']]);
  const raw = await app.request(`/api/files/${m.fileId}/raw`); assert.equal(raw.headers.get('content-type'), 'image/svg+xml'); await raw.body?.cancel();
});
