import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-setup-')); after(() => clear(root));
const run = (hermes: string, data: string) => { const env = { ...process.env, HERMES_HOME: hermes, HERMES_PWA_DATA: data, HERMES_PWA_CONFIG: '' }; const out = execFileSync(process.execPath, ['bin/setup.ts'], { cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8', env }); return { out, file: path.join(data, 'config.json'), read: () => JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')) }; };

test('setup finds the direct chat and the group used most, and keeps what was filled in', () => {
  const h = path.join(root, 'h'); fs.mkdirSync(h); const db = new DatabaseSync(path.join(h, 'state.db')); db.exec('CREATE TABLE sessions(id TEXT, session_key TEXT)');
  for (const [i, k] of ['dm:7000000042', 'group:-1007000000100:1', 'group:-1007000000100:2', 'group:-1007000000200:1'].entries()) db.prepare('INSERT INTO sessions VALUES(?,?)').run(String(i), `agent:main:telegram:${k}`); db.close();
  const a = run(h, path.join(root, 'd')); assert.deepEqual(a.read().telegram, { userId: '7000000042', groupId: '-1007000000100' }); if (process.platform !== 'win32') assert.equal(fs.statSync(a.file).mode & 0o777, 0o600);
  assert.ok(!/70000000/.test(a.out), 'it does not print the ids');
  fs.writeFileSync(a.file, JSON.stringify({ ...a.read(), owner: 'Sam', origin: 'https://x.example', topics: { 1: 'Ideas' } }));
  const b = run(h, path.join(root, 'd')).read(); assert.deepEqual([b.owner, b.origin, b.topics], ['Sam', 'https://x.example', { 1: 'Ideas' }]);
});
test('with two people in direct chats it never guesses who the owner is', () => {
  const h = path.join(root, 'two'); fs.mkdirSync(h); const db = new DatabaseSync(path.join(h, 'state.db')); db.exec('CREATE TABLE sessions(id TEXT, session_key TEXT)');
  for (const [i, k] of ['dm:7000000042', 'dm:7000000043', 'dm:7000000043', 'group:-1007000000100:1'].entries()) db.prepare('INSERT INTO sessions VALUES(?,?)').run(String(i), `agent:main:telegram:${k}`); db.close();
  const a = run(h, path.join(root, 'two-d')); assert.deepEqual(a.read().telegram, { userId: '', groupId: '-1007000000100' }); assert.match(a.out, /2 people/); assert.ok(!/70000000/.test(a.out));
});
test('without Telegram, or before Hermes has run, setup still writes the file', () => {
  assert.deepEqual(run(path.join(root, 'none'), path.join(root, 'e')).read().telegram, { userId: '', groupId: '' });
});
