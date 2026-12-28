import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { Ctx, Env } from '../server/ctx.ts';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'clip-test-'))); process.env.HOME = root; process.env.HERMES_HOME = path.join(root, '.hermes'); process.env.HERMES_PWA_DATA = path.join(root, 'data');
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { Hono } = await import('hono'); const { HttpError } = await import('../server/cards.ts');
const { registerClipboard, sameComputer, toClipboard } = await import('../server/clipboard.ts');
const src = path.join(root, 'abc123'); fs.writeFileSync(src, 'a video');
const LOCAL = { host: 'localhost:9140' };

function setup(works = true, able = true) {
  const got: { file: string; text: string }[] = []; const app = new Hono<Env>(); app.onError((e, c) => c.json({ error: e.message }, e instanceof HttpError ? (e.status as 400) : 500));
  const known: Record<string, object> = { v: { kind: 'video', name: 'wrap 2026.mp4' }, evil: { kind: 'video', name: '../../x.mp4' }, d: { kind: 'document', name: 'a.pdf' } };
  registerClipboard(app, { files: { media: (id: string) => known[id] ?? null, storedPath: (id: string) => (known[id] ? src : null) } } as unknown as Ctx, async (file) => { got.push({ file, text: fs.readFileSync(file, 'utf8') }); return works; }, able);
  return { got, press: (id: string, headers: Record<string, string> = LOCAL) => app.request(`/api/files/${id}/clipboard`, { method: 'POST', headers }) };
}

test('only a page on the same computer counts as here', () => {
  const own = ['127.0.0.1', '100.64.0.1', 'fd7a:115c:a1e0::1', 'fe80::1%lo0'];
  for (const ip of ['100.64.0.1', '::ffff:100.64.0.1', 'FD7A:115C:A1E0::1', '1.2.3.4, 100.64.0.1']) assert.equal(sameComputer(ip, 'pc.example.ts.net', own), true, ip);
  // What a visitor writes in the header themselves comes first; the last address is the one the proxy saw.
  for (const ip of ['100.64.0.2', '100.64.0.1, 100.64.0.2', 'unknown', ' ']) assert.equal(sameComputer(ip, 'localhost', own), false, ip);
  assert.equal(sameComputer(undefined, 'localhost:5199', own), true); assert.equal(sameComputer(undefined, 'pc.example.ts.net', own), false); assert.equal(sameComputer(undefined, 'localhost.example.com', own), false); assert.equal(sameComputer(undefined, undefined, own), false);
});

test('a video goes to the clipboard whole and under its own name', async () => {
  const { got, press } = setup(); assert.deepEqual(await (await press('v')).json(), { here: true, size: 7 });
  assert.equal(path.basename(got[0].file), 'wrap 2026.mp4'); assert.equal(got[0].text, 'a video'); assert.ok(fs.existsSync(got[0].file), 'it is read when it is pasted');
  await press('evil'); assert.ok(got[1].file.startsWith(path.join(root, 'data', 'clip', 'v-'))); assert.equal(path.dirname(path.dirname(got[1].file)), path.join(root, 'data', 'clip'));
  const old = path.dirname(got[0].file); fs.utimesSync(old, 1, 1); setup(); assert.equal(fs.existsSync(old), false, 'gone after a day'); assert.ok(fs.existsSync(got[1].file));
});

test('from another device nothing is touched, and what is not a video is refused', async () => {
  const { got, press } = setup(); assert.deepEqual(await (await press('v', { 'x-forwarded-for': '203.0.113.9' })).json(), { here: false }); assert.equal(got.length, 0);
  assert.equal((await press('d')).status, 400); assert.equal((await press('nope')).status, 404); assert.equal(got.length, 0);
});

test('a computer that cannot do it does not copy the file first', async () => { const { got, press } = setup(true, false); assert.deepEqual(await (await press('v')).json(), { here: false }); assert.equal(got.length, 0); });

test('a clipboard that refuses is not called a success, and leaves nothing behind', async () => {
  const { got, press } = setup(false); assert.deepEqual(await (await press('v')).json(), { here: false, size: 7 }); assert.equal(fs.existsSync(path.dirname(got[0].file)), false);
});

test('on macOS the file is there the way Finder puts it', { skip: process.platform !== 'darwin' }, async () => {
  const file = path.join(root, "it's & ñ $(x).mp4"); fs.writeFileSync(file, 'x'); const board = `hermes-test-${process.pid}`; assert.equal(await toClipboard(file, board), true);
  const read = "function run(a){ObjC.import('AppKit');const b=$.NSPasteboard.pasteboardWithName(a[0]);const u=$.NSURL.URLWithString(b.stringForType('public.file-url')).path.js;b.releaseGlobally;return u}";
  assert.equal(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', read, board], { encoding: 'utf8' }).trim().normalize('NFC'), file.normalize('NFC'));
});
