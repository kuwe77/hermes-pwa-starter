import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { address, trouble, type Served } from '../bin/check.ts';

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
test('it knows its own address again, also after the port on the Mac was changed', () => {
  assert.equal(trouble(on({ 8447: 9140 }), 8447, 9140, null), null);
  assert.equal(trouble(on({ 8447: 9140 }), 8447, 9150, { app, port: 9140, https: 8447 }), null);
  assert.match(trouble(on({ 8447: 9140 }), 8447, 9150, null)!, /something else/);
});
test('it refuses a port that is open to the internet, and an address the app would not accept', () => {
  assert.match(trouble(on({ 8447: 9140 }, [8447]), 8447, 9140, null)!, /Funnel/); assert.equal(trouble(on({ 8447: 9140 }, [443]), 8447, 9140, null), null);
  assert.deepEqual(address('https://m.t.ts.net:8447/'), { origin: 'https://m.t.ts.net:8447', https: 8447 }); assert.equal(address('https://m.t.ts.net').https, 443);
  for (const bad of ['', 'm.t.ts.net:8447', 'http://m.t.ts.net:8447', 'https://m.t.ts.net:8447/app', 'https://m.t.ts.net:443', 'https://M.t.ts.net:8447']) assert.throws(() => address(bad), Error, bad);
});
test('the installer is valid zsh', { skip: process.platform !== 'darwin' }, () => { execFileSync('/bin/zsh', ['-n', path.join(import.meta.dirname, '../scripts/install.sh')]); });
