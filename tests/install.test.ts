import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { address, check, free, trouble, type Served } from '../bin/check.ts';
import { arch, nameFor, shutAll, withoutShut } from '../bin/own.ts';
import { plist, script, service, unit, tailscaleUnit } from '../bin/service.ts';
import { how } from '../bin/how.ts';
import { account, refusal, trusted } from '../bin/tailscale.ts';
import { clear } from './clear.ts';

const on = (map: Record<number, number>, funnel: number[] = []): Served => ({
  TCP: Object.fromEntries(Object.keys(map).map((k) => [k, { HTTPS: true }])), AllowFunnel: Object.fromEntries(funnel.map((p) => [`m.t.ts.net:${p}`, true])),
  Web: Object.fromEntries(Object.entries(map).map(([k, p]) => [`m.t.ts.net:${k}`, { Handlers: { '/': { Proxy: `http://127.0.0.1:${p}` } } }])),
});
const app = '/x/app';

test('the installer never takes an address that something else uses', () => {
  assert.equal(trouble({}, 8447, 9140, null), null); assert.equal(trouble(on({ 443: 3000 }), 8447, 9140, null), null);
  assert.match(trouble(on({ 443: 3000 }), 443, 9140, null)!, /something else on port 443/);
  assert.match(trouble(on({ 443: 3000, 8447: 9140 }), 443, 9140, { app, port: 9140, https: 8447 })!, /something else on port 443/, 'being on one port already is no pass for another');
  assert.match(trouble({ TCP: { 8447: { TCPForward: '127.0.0.1:22' } } }, 8447, 9140, null)!, /something else/);
  const more = on({ 8447: 9140 }); more.Web!['m.t.ts.net:8447'].Handlers!['/other'] = { Proxy: 'http://127.0.0.1:1' }; assert.match(trouble(more, 8447, 9140, null)!, /something else/);
});
test('it knows its own address again, also after the port on the computer was changed', () => {
  assert.equal(trouble(on({ 8447: 9140 }), 8447, 9140, null), null);
  assert.equal(trouble(on({ 8447: 9140 }), 8447, 9150, { app, port: 9140, https: 8447 }), null);
  assert.match(trouble(on({ 8447: 9140 }), 8447, 9150, null)!, /something else/);
});
test('it refuses a port that is open to the internet, and an address the app would not accept', () => {
  assert.match(trouble(on({ 8447: 9140 }, [8447]), 8447, 9140, null)!, /Funnel/); assert.equal(trouble(on({ 8447: 9140 }, [443]), 8447, 9140, null), null);
  assert.deepEqual(address('https://m.t.ts.net:8447/'), { origin: 'https://m.t.ts.net:8447', https: 8447 }); assert.equal(address('https://m.t.ts.net').https, 443);
  for (const bad of ['', 'm.t.ts.net:8447', 'http://m.t.ts.net:8447', 'https://m.t.ts.net:8447/app', 'https://m.t.ts.net:443', 'https://M.t.ts.net:8447']) assert.throws(() => address(bad), Error, bad);
});

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-inst-')); after(() => clear(root));
test('nothing is changed while a port is taken, and an app installed from another folder is left alone', async () => {
  const taken = net.createServer(); await new Promise<void>((ok) => taken.listen(0, '127.0.0.1', ok)); const port = (taken.address() as net.AddressInfo).port;
  const other = path.join(root, 'other'); fs.mkdirSync(path.join(other, 'server'), { recursive: true }); fs.writeFileSync(path.join(other, 'server/index.ts'), '');
  const own = (o: object) => fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ origin: 'https://m.t.ts.net:8447', port, ...o })); const was = (o: object) => fs.writeFileSync(path.join(root, 'installed.json'), JSON.stringify({ app, port, https: 8447, ...o }));
  own({}); assert.equal(await free(port), false); await assert.rejects(check(root, app, false, {}), /already used on this computer/);
  was({}); assert.equal((await check(root, app, true, {})).port, port, 'the one on that port is this app itself'); await assert.rejects(check(root, app, false, {}), /already used/, 'not once it was removed');
  was({ app: other }); await assert.rejects(check(root, app, true, {}), /already installed from .*app:remove/s);
  taken.close(); own({ port: 80 }); await assert.rejects(check(root, app, false, {}), /1024 to 65535/); own({ origin: '' }); await assert.rejects(check(root, app, false, {}), /Turn Tailscale on/);
});

test('a port is taken whichever way the other program listens', async () => {
  for (const host of ['0.0.0.0', '::', '::1', undefined]) {
    const s = net.createServer(); const up = await new Promise<boolean>((ok) => { s.once('error', () => ok(false)); s.listen(0, host, () => ok(true)); }); if (!up) continue; // no IPv6 here
    assert.equal(await free((s.address() as net.AddressInfo).port), false, host); s.close();
  }
});

const about = { app: '/home/sam/a b & c', node: '/opt/node 26/bin/node', log: '/home/sam/.hermes-pwa/logs/app.log', env: { HERMES_HOME: '/srv/100%/$x "q"' } };
test('Linux: a user service that comes back by itself, with odd folder names kept whole', () => {
  const u = unit(about, '/home/sam', false);
  assert.match(u, /^WorkingDirectory=\/home\/sam\/a b & c$/m); assert.match(u, /^ExecStart="\/opt\/node 26\/bin\/node" "\/home\/sam\/a b & c\/server\/index\.ts"$/m);
  assert.match(u, /^Environment="HERMES_HOME=\/srv\/100%%\/\$x \\"q\\""$/m); assert.match(u, /^Restart=always$/m); assert.match(u, /^WantedBy=default\.target$/m); assert.doesNotMatch(u, /^Environment="HOME=/m);
  const r = unit(about, '/root', true); assert.match(r, /^WantedBy=multi-user\.target$/m); assert.match(r, /^Environment="HOME=\/root"$/m);
  assert.equal(service('linux', '/home/sam').file, process.getuid?.() === 0 ? '/etc/systemd/system/hermes-pwa.service' : path.join('/home/sam', '.config/systemd/user/hermes-pwa.service'));
});
test('Linux: the app\'s own Tailscale runs as the person, without a network device', () => {
  const u = tailscaleUnit('/home/sam/a b%/tailscale'); assert.match(u, /^ExecStart="\/home\/sam\/a b%%\/tailscale\/tailscaled" --tun=userspace-networking --port=0 "--statedir=\/home\/sam\/a b%%\/tailscale\/state" "--socket=\/home\/sam\/a b%%\/tailscale\/tailscaled\.sock"$/m);
  assert.match(u, /^WantedBy=default\.target$/m); assert.match(tailscaleUnit('/root/x', true), /^WantedBy=multi-user\.target$/m);
  assert.deepEqual(['Sam\'s PC', 'box.lan', 'ÄÖ', 'x'.repeat(80)].map(nameFor), ['sam-s-pc-hermes', 'box-hermes', 'computer-hermes', `${'x'.repeat(50)}-hermes`]); assert.deepEqual(['x64', 'arm64', 'ppc64'].map(arch), ['amd64', 'arm64', undefined]);
});
test('Linux: the app\'s own Tailscale passes on the app\'s port and nothing else', () => {
  const first = shutAll(null, 8447); assert.equal(Object.keys(first.TCP!).length, 65_534); assert.equal(first.TCP!['8447'], undefined); assert.deepEqual([1, 22, 5432, 9140, 65535].map((p) => first.TCP![p]), Array(5).fill({ TCPForward: '127.0.0.1:1' }));
  assert.equal(Object.keys(shutAll(null).TCP!).length, 65_535, 'before the app is there, nothing is open');
  const web = { 'pc.x.ts.net:8447': { Handlers: { '/': { Proxy: 'http://127.0.0.1:9140' } } } }; const on = { ...first, TCP: { ...first.TCP, 8447: { HTTPS: true } }, Web: web };
  assert.deepEqual(shutAll(on, 8447), on, 'running it again changes nothing'); assert.deepEqual(withoutShut(on), { TCP: { 8447: { HTTPS: true } }, Web: web });
  assert.equal(shutAll(on, 9000).TCP!['9000'], undefined, 'another port can be picked later'); assert.equal(trouble(withoutShut(on)!, 9000, 9140, null), null); assert.equal(withoutShut(null), null);
});
test('macOS: a launch agent the system accepts', () => {
  const p = plist(about, '/Users/sam'); assert.match(p, /<string>\/home\/sam\/a b &amp; c\/server\/index\.ts<\/string>/); assert.match(p, /<key>KeepAlive<\/key><true\/>/);
  if (process.platform === 'darwin') { const f = path.join(root, 'a.plist'); fs.writeFileSync(f, p); execFileSync('/usr/bin/plutil', ['-lint', f]); }
});
test('Windows: a hidden script that starts the app again until its file is deleted', () => {
  const v = script({ app: 'C:\\Users\\Zoë B\\app', node: 'C:\\Program Files\\nodejs\\node.exe', log: 'C:\\Users\\Zoë B\\.hermes-pwa\\logs\\app.log', env: { HERMES_HOME: 'D:\\h' } });
  assert.ok(v.includes('sh.Run "cmd /d /s /c """"C:\\Program Files\\nodejs\\node.exe"" ""C:\\Users\\Zoë B\\app\\server\\index.ts"" >> ""C:\\Users\\Zoë B\\.hermes-pwa\\logs\\app.log"" 2>&1""", 0, True'), v);
  assert.match(v, /Do While fso\.FileExists\(WScript\.ScriptFullName\)/); assert.match(v, /Item\("HERMES_HOME"\) = "D:\\h"/);
  const b = service('win32', 'C:\\Users\\Zoë B').text({ ...about, app: 'C:\\Zoë' }) as Buffer; assert.deepEqual([...b.subarray(0, 2)], [0xff, 0xfe], 'names with accents need UTF-16'); assert.ok(b.toString('utf16le').includes('Zoë'));
  assert.throws(() => service('freebsd' as NodeJS.Platform), /npm start/);
});
test('when Tailscale refuses, the words say what to do', () => {
  const no = refusal('Access denied: serve config denied\nUse \'sudo tailscale serve\'', 'linux'); assert.match(no, /npm run tailscale/); assert.match(refusal('Logged out.\nLog in at: https://login.tailscale.com/a/abc', 'linux'), /not signed in.*npm run tailscale/); assert.match(refusal('Machine is not yet approved by tailnet admin.', 'linux'), /admin\/machines/); assert.doesNotMatch(no, /sudo/, 'nobody is sent to a terminal'); assert.match(refusal('Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=abc\n', 'linux'), /^ {2}https:\/\/login\.tailscale\.com\/f\/serve\?node=abc$/m); assert.match(refusal('Serve is not enabled on your tailnet', 'linux'), /MagicDNS and HTTPS/); assert.doesNotMatch(refusal('denied', 'darwin'), /operator/);
});
test('it knows whose Tailscale this computer is on, and that a tagged one is nobody\'s', () => {
  const User = { 7: { LoginName: 'sam@example.com' }, 8: { LoginName: 'eve@example.com' } };
  assert.equal(account({ Self: { UserID: 7 }, User }), 'sam@example.com'); assert.equal(account({ Self: { UserID: 7, Tags: ['tag:server'] }, User }), '');
  for (const s of [null, {}, { Self: {} }, { Self: { UserID: 9 }, User }, { Self: { UserID: 7 } }]) assert.equal(account(s), '');
});
test('the steps for the phone name Tailscale first, and a code only when there is one', () => {
  const a = how('https://m.t.ts.net:8447', 'sam@example.com'); assert.match(a, /tailscale\.com\/download[\s\S]*as sam@example\.com[\s\S]*Safari[\s\S]*Sign in with Tailscale/); assert.doesNotMatch(a, /code/i);
  const b = how('https://m.t.ts.net:8447', '', 'K7QM4TXR'); assert.match(b, /Code {3}K7QM-4TXR/); assert.doesNotMatch(b, /Sign in with Tailscale/); assert.match(how('x', 'sam@example.com', 'K7QM4TXR'), /needs no code/);
});
test('one tap only where nobody can go around Tailscale Serve', () => {
  const s = { login: 'sam@example.com', tun: true }; assert.equal(trusted(s, false), 'sam@example.com'); assert.equal(trusted({ ...s, tun: false }, false), ''); assert.equal(trusted({ ...s, tun: false }, true), 'sam@example.com', 'its own Tailscale has the port shut'); assert.equal(trusted(null, true), '');
});
