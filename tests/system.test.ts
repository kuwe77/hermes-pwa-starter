import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { allowedPath, cronOutput } from '../server/files.ts';
import { delivered } from '../server/sources/crons.ts';
import { cleanAssistant, cleanUser } from '../server/hermes/clean.ts';
import { childEnv, fromHome, gatewayAddress, hermesHome, program } from '../server/system.ts';
import { clear } from './clear.ts';

// Short on purpose: a socket's path may be about 100 letters at most.
const root = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'hs-')); after(() => clear(root));
const posix = { skip: process.platform === 'win32' };

test('Hermes is found where each system keeps it, and a bot of its own never moves it', () => {
  assert.equal(hermesHome({}, 'linux', '/home/sam'), '/home/sam/.hermes'); assert.equal(hermesHome({}, 'darwin', '/Users/sam'), '/Users/sam/.hermes');
  assert.equal(hermesHome({ LOCALAPPDATA: 'C:\\Users\\sam\\AppData\\Local' }, 'win32', 'C:\\Users\\sam'), 'C:\\Users\\sam\\AppData\\Local\\hermes'); assert.equal(hermesHome({}, 'win32', 'C:\\Users\\sam'), 'C:\\Users\\sam\\AppData\\Local\\hermes');
  assert.equal(hermesHome({ HERMES_HOME: '/srv/hermes' }, 'linux', '/home/sam'), '/srv/hermes'); assert.equal(hermesHome({ HERMES_HOME: '/home/sam/.hermes/profiles/dev/' }, 'linux', '/home/sam'), '/home/sam/.hermes');
  assert.equal(hermesHome({ HERMES_HOME: 'D:\\h\\profiles\\dev' }, 'win32', 'C:\\Users\\sam'), 'D:\\h');
});
test('the running Hermes: a pipe with its own name on Windows', () => {
  const name = (s: string) => `\\\\.\\pipe\\hermes-gateway-${createHash('sha256').update(s).digest('hex').slice(0, 16)}`;
  assert.equal(gatewayAddress('C:\\Nobody\\Hermes', 'win32'), name('c:\\nobody\\hermes')); assert.equal(gatewayAddress('C:\\İb', 'win32'), name('c:\\İb'));
});
test('the running Hermes: its socket, or the place it names when its own folder cannot hold one', posix, async () => {
  const direct = path.join(root, 'gateway.sock'); const far = path.join(root, 'far'); const note = `${direct}.path`; const doors: net.Server[] = [];
  const open = async (f: string, mode: number) => { const s = net.createServer(); doors.push(s); await new Promise<void>((ok) => s.listen(f, ok)); fs.chmodSync(f, mode); };
  assert.equal(gatewayAddress(root), direct, 'nothing there yet'); await open(far, 0o600); fs.writeFileSync(note, far, { mode: 0o600 }); assert.equal(gatewayAddress(root), far);
  fs.chmodSync(note, 0o666); assert.equal(gatewayAddress(root), direct, 'a note others can write is not believed'); fs.chmodSync(note, 0o600);
  await open(direct, 0o600); assert.equal(gatewayAddress(root), direct); fs.chmodSync(far, 0o666); fs.chmodSync(direct, 0o666); assert.equal(gatewayAddress(root), direct);
  for (const s of doors) s.close();
});
test('helpers get what they need to start and nothing private', () => {
  process.env.MY_API_KEY = 'x'; const e = childEnv(); assert.ok(e.PATH); assert.ok(!('MY_API_KEY' in e)); delete process.env.MY_API_KEY;
  assert.equal(fromHome('~/a/b.png'), path.join(os.homedir(), 'a/b.png')); assert.equal(fromHome('/a/~/b'), '/a/~/b');
});
test('a program is found on the PATH or in the extra folders, else nothing', posix, () => {
  fs.writeFileSync(path.join(root, 'zz-tool'), ''); assert.equal(program('zz-tool'), null); assert.equal(program('zz-tool', [root]), path.join(root, 'zz-tool'));
});
test('files on Windows and Linux are judged by the same rules', () => {
  const win = (p: string) => allowedPath(p, 'C:\\Users\\Sam', 'C:\\Users\\Sam\\AppData\\Local\\hermes', 'win32');
  for (const p of ['C:\\Users\\Sam\\Documents\\a.pdf', 'c:\\users\\sam\\AppData\\Local\\hermes\\cache\\images\\a.png']) assert.equal(win(p), true, p);
  for (const p of ['C:\\Users\\Sam\\AppData\\Local\\hermes\\config.yaml', 'C:\\Users\\Sam\\AppData\\Roaming\\x\\a.pdf', 'C:\\Users\\Samuel\\Documents\\a.pdf', 'C:\\Users\\Sam\\.ssh\\id_rsa', 'C:\\Users\\Sam\\Documents\\secrets\\a.png', 'C:\\Windows\\a.png', '\\\\other\\share\\a.png']) assert.equal(win(p), false, p);
  assert.equal(win('C:\\Users\\Sam\\Documents\\p.kdbx::$DATA'), false); const tr = (p: string) => allowedPath(`C:\\Users\\İbrahim\\${p}`, 'C:\\Users\\İbrahim', 'C:\\Users\\İbrahim\\AppData\\Local\\hermes', 'win32');
  assert.equal(tr('AppData\\Local\\hermes\\cache\\images\\a.png'), true); assert.equal(tr('AppData\\Roaming\\Code\\a.json'), false);
  const lin = (p: string) => allowedPath(p, '/home/sam', '/home/sam/.hermes', 'linux');
  assert.equal(lin('/home/sam/Documents/A.PDF'), true); assert.equal(lin('/home/sam/.hermes/cache/images/a.png'), true);
  for (const p of ['/home/Sam/Documents/a.pdf', '/home/sam/Docs/ID_RSA', '/home/sam/snap/x/a.png', '/home/sam/Docs/Secrets/a.png', '/root/a/b.pdf']) assert.equal(lin(p), false, p);
});
test('a report of a scheduled job reads the same with Windows line endings', () => {
  const doc = '# Cron\n**Response Characters:** 9\n## Response\n\nAll done.\n'; const old = '# Cron\n\n## Prompt\nx\n## Response\n\nhi'; const crlf = (s: string) => s.replaceAll('\n', '\r\n');
  assert.deepEqual(delivered(crlf(doc)), delivered(doc)); assert.equal(delivered(crlf(doc))?.text, 'All done.'); assert.equal(cronOutput(crlf(old)).trim(), 'hi'); assert.equal(cronOutput(crlf('# C\n\n---\n\nout')).trim(), 'out');
});
test('files Hermes names with a Windows path are understood', () => {
  assert.deepEqual(cleanAssistant('Done.\nMEDIA:C:\\Users\\Sam\\out\\plan v2.pdf').paths, ['C:\\Users\\Sam\\out\\plan v2.pdf']); assert.equal(cleanAssistant('Done.\nMEDIA:C:/out/a.png').text, 'Done.');
  assert.deepEqual(cleanUser("[The user sent a document: 'a.pdf'. The file is saved at: C:\\h\\cache\\documents\\doc_1_a.pdf]\nRead it").paths, ['C:\\h\\cache\\documents\\doc_1_a.pdf']);
});

test('each device is called what it is', async () => {
  const { deviceName } = await import('../src/lib/push.ts'); const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  const name = (userAgent: string, maxTouchPoints = 0, platform = '') => { Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent, platform, maxTouchPoints } }); return deviceName(); };
  try {
    assert.equal(name('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'), 'Android'); assert.equal(name('Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0'), 'Linux'); assert.equal(name('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows');
    assert.equal(name('Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)'), 'iPhone'); assert.equal(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5, 'MacIntel'), 'iPad'); assert.equal(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0, 'MacIntel'), 'Mac');
  } finally { Object.defineProperty(globalThis, 'navigator', was); }
});
