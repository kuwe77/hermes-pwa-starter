import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-link-'));
Object.assign(process.env, { HERMES_HOME: root, HERMES_PWA_DATA: path.join(root, 'data') });
/** What Hermes says instead of its usual answer. */
let answer: (verb: string) => object | null = () => null;
const door = net.createServer((s) => s.on('data', (d) => { const verb = JSON.parse(String(d)).verb; s.end(JSON.stringify(answer(verb) ?? { ok: true, result: verb === 'identify' ? { hermes_home: root, instance_id: 'i', api_origin: 'http://127.0.0.1:1' } : { ticket: 't' } }) + '\n'); }));
const { gatewayAddress } = await import('../server/system.ts');
await new Promise<void>((ok) => door.listen(gatewayAddress(root), ok));
after(() => { door.close(); clear(root); });

/** A socket that opens at once and answers every call except where told to stay silent. */
class Fake extends EventTarget {
  static OPEN = 1; static all: Fake[] = []; static mute = 0;
  readyState = 1; sent: any[] = []; onopen: any; onclose: any; onmessage: any; onerror: any; silent = Fake.mute-- > 0;
  constructor() { super(); Fake.all.push(this); setTimeout(() => this.onopen?.(), 0); }
  send(raw: string) { const f = JSON.parse(raw); this.sent.push(f); if (!this.silent && f.method) setTimeout(() => this.say({ id: f.id, result: {} }), 0); }
  say(f: unknown) { this.onmessage?.({ data: JSON.stringify(f) }); }
  close() { this.readyState = 2; }
  /** The far end finally lets go. */
  gone() { this.readyState = 3; this.onclose?.(); this.dispatchEvent(new Event('close')); }
}
(globalThis as any).WebSocket = Fake;
const { GatewayLink } = await import('../server/hermes/link.ts');
const until = async (f: () => unknown) => { for (let i = 0; i < 200; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('never happened'); };

test('a socket given up on cannot disturb the one that replaced it', async () => {
  Fake.mute = 1; const link = new GatewayLink(); const states: string[] = []; const events: any[] = [];
  link.on('state', (s) => states.push(s)); link.on('event', (e) => events.push(e));
  const rpc = link.rpc.bind(link); link.rpc = ((m: string, p: any) => rpc(m, p, 100)) as typeof link.rpc;
  link.start(); await until(() => link.state === 'live');
  const [old, now] = Fake.all; assert.equal(Fake.all.length, 2); assert.equal(old.readyState, 2);
  for (const s of [old, now]) s.say({ method: 'event', params: { type: 'message.delta' } });
  old.gone(); await new Promise((r) => setTimeout(r, 700));
  assert.equal(events.length, 1); assert.equal(link.state, 'live'); assert.equal(Fake.all.length, 2); assert.deepEqual(states, ['live']);
  link.decline('srq-1', 'no'); const f = now.sent.at(-1); assert.deepEqual([f.id, f.method, f.error.message], ['srq-1', undefined, 'no']);
  now.gone(); assert.equal(link.state, 'connecting'); await until(() => link.state === 'live'); assert.equal(Fake.all.length, 3); link.stop();
});

test('a Hermes without session tickets is called too old, not restarting, until it is updated', async () => {
  answer = (verb) => (verb === 'identify' ? null : { ok: false, error: `unknown verb: '${verb}'`, protocol: 1, supported_verbs: ['identify', 'status'] });
  const link = new GatewayLink(); const states: string[] = []; link.on('state', (s) => states.push(s));
  try {
    link.start(); await until(() => link.state === 'old'); await new Promise((r) => setTimeout(r, 700)); assert.deepEqual(states, ['old'], 'trying again must not make it flicker');
    answer = () => ({ ok: false, error: 'PermissionError: stale runtime instance' }); await until(() => link.state === 'down');
    answer = () => null; await until(() => link.state === 'live'); assert.deepEqual(states, ['old', 'down', 'live']);
  } finally { answer = () => null; link.stop(); }
});
