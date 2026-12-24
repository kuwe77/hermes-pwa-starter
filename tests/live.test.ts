import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-live-'));
Object.assign(process.env, { HERMES_HOME: path.join(root, 'hermes'), HERMES_PWA_DATA: path.join(root, 'data'), HERMES_PWA_SOURCES: '0' });
console.error = () => {};
const { build } = await import('../server/index.ts');
const { ctx, app } = await build({ dbFile: ':memory:', connect: false });
ctx.db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,fresh_at) VALUES(?,?,?,?,?,?)').run('dev1', 'x', createHash('sha256').update('tok').digest('hex'), Date.now(), Date.now(), Date.now());
after(() => { fs.rmSync(root, { recursive: true, force: true }); setTimeout(() => process.exit(), 200).unref(); });

/** Reads frames until one satisfies `last`; `each` runs after every frame, while the rest is still being written. */
async function stream(from: number | null, last: (d: any) => boolean, each = (_d: any) => {}) {
  const stop = new AbortController(); const r = await app.request(`http://localhost:9140/api/live${from ? `?from=${from}` : ''}`, { headers: { host: 'localhost:9140', cookie: 'hermes_pwa=tok' }, signal: stop.signal });
  const got: { id: number; data: any }[] = []; let rest = ''; const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read(); if (done) return got;
    rest += value; const parts = rest.split('\n\n'); rest = parts.pop()!;
    for (const p of parts) { const f = { id: Number(p.match(/^id: ?(.*)$/m)?.[1]), data: JSON.parse(p.match(/^data: ?(.*)$/m)![1]) }; got.push(f); each(f.data); if (last(f.data)) { await reader.cancel(); stop.abort(); return got; } }
  }
}

test('what happens while a phone is catching up reaches it too, once and in order', { timeout: 10_000 }, async () => {
  const from = ctx.bus.seq; for (let i = 0; i < 30; i++) ctx.bus.emit({ type: 'delta', topicId: 't:1', text: String(i) });
  let once = false;
  const got = await stream(from, (d) => d.text === 'late', (d) => { if (!once && d.text === '3') { once = true; ctx.bus.emit({ type: 'delta', topicId: 't:1', text: 'late' }); } });
  assert.deepEqual([got[0].data.type, got[0].data.replayed], ['hello', true]);
  assert.deepEqual(got.slice(1).map((g) => g.data.text), [...Array.from({ length: 30 }, (_x, i) => String(i)), 'late']);
  assert.equal(got[0].id, from, 'a phone cut off after the hello asks for the same stretch again');
  assert.deepEqual(got.map((g) => g.id), [...got.map((g) => g.id)].sort((a, b) => a - b));
});

test('a first visit starts at now, with nothing to replay', { timeout: 10_000 }, async () => {
  const got = await stream(null, (d) => d.type === 'delta', (d) => { if (d.type === 'hello') ctx.bus.emit({ type: 'delta', topicId: 't:1', text: 'new' }); });
  assert.deepEqual([got.length, got[0].data.replayed, got[1].data.text], [2, false, 'new']);
});
