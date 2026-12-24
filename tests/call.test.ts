import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { dial, errands, hangUp, mute, newTalk, record, stayAwake } from '../src/lib/voice.ts';

const g = globalThis as any; const put = (o: object, k: string, value: unknown) => Object.defineProperty(o, k, { configurable: true, writable: true, value });
let track: { live: boolean; enabled: boolean }; let peer: { closed: boolean; answer: unknown }; let posts: { path: string; body: any; keepalive?: boolean }[]; let openMic: () => void; let wait: Promise<void>; let duringSession: () => void;
beforeEach(() => {
  posts = []; peer = null as any; track = null as any; duringSession = () => {}; wait = Promise.resolve(); openMic = () => {};
  put(navigator, 'mediaDevices', { getUserMedia: async () => { await wait; track = { live: true, enabled: true }; const t = Object.assign(track, { stop() { t.live = false; } }); return { getTracks: () => [t], getAudioTracks: () => [t] }; } });
  g.AudioContext = class { createAnalyser() { return {}; } createMediaStreamSource() { return { connect() {} }; } async close() {} };
  g.MediaRecorder = class { static isTypeSupported() { return true; } state = 'recording'; start() {} };
  g.RTCPeerConnection = class { iceGatheringState = 'complete'; localDescription = { sdp: 'v=0' }; closed = false; answer = null; constructor() { peer = this; } addTrack() {} createDataChannel() { return { close() {} }; } async createOffer() { return {}; } async setLocalDescription() {} async setRemoteDescription(a: any) { this.answer = a; } close() { this.closed = true; } };
  g.fetch = async (path: string, o: any) => { posts.push({ path, body: JSON.parse(o.body), keepalive: o.keepalive }); if (path.endsWith('/session')) duringSession(); return Response.json({ sdp: 'v=0', callId: 'c1', dialect: 'ga', briefing: null }); };
});
const slowMic = () => { wait = new Promise((ok) => { openMic = ok; }); };
const on = { track() {}, state() {}, message() {} };

test('hanging up before the microphone opens leaves nothing on and starts no session', async () => {
  slowMic(); const t = newTalk('t:1'); const p = dial(t, on); hangUp(t); openMic();
  assert.equal(await p, false); assert.equal(track.live, false); assert.equal(peer, null); assert.deepEqual(posts, []);
});

test('hanging up while the session is being made ends that session', async () => {
  const t = newTalk('t:1'); duringSession = () => hangUp(t);
  assert.equal(await dial(t, on), false); assert.equal(track.live, false); assert.equal(peer.closed, true); assert.equal(peer.answer, null);
  assert.deepEqual(posts.map((p) => p.path), ['/api/voice/session', '/api/voice/end']); assert.equal(posts[1].body.callId, 'c1');
});

test('mute pressed before the microphone opens is kept', async () => {
  slowMic(); const t = newTalk('t:1'); const p = dial(t, on); mute(t, true); openMic(); assert.ok(await p); assert.equal(track.enabled, false); mute(t, false); assert.equal(track.enabled, true);
});

test('hanging up is sent once and survives the page closing', async () => {
  const t = newTalk('t:1'); await dial(t, on); t.said = [{ id: '1', role: 'you', text: 'hi' }]; hangUp(t); hangUp(t);
  const ends = posts.filter((p) => p.path.endsWith('/end')); assert.equal(ends.length, 1); assert.equal(ends[0].keepalive, true); assert.deepEqual(ends[0].body.transcript, [{ role: 'you', text: 'hi' }]);
});

test('a voice note opened after they left closes its microphone', async () => { let here = true; slowMic(); const p = record(() => here); here = false; openMic(); assert.equal(await p, null); assert.equal(track.live, false); });

test('the screen lock is taken again after the system drops it, never twice, never after the call', async () => {
  const locks: { released: boolean }[] = []; put(navigator, 'wakeLock', { request: async () => { const l = { released: false, async release() { l.released = true; } }; locks.push(l); return l; } }); g.document = { visibilityState: 'visible' };
  const t = newTalk('t:1'); await stayAwake(t); await stayAwake(t); assert.equal(locks.length, 1);
  locks[0].released = true; await stayAwake(t); assert.equal(locks.length, 2); hangUp(t); await stayAwake(t); assert.equal(locks.length, 2); assert.equal(locks[1].released, true);
});

test('each finished turn answers the oldest request', () => {
  const q = errands(); const a = q.add('A'); q.sent(a, false); const b = q.add('B'); q.sent(b, true);
  assert.equal(q.now(), a); assert.equal(q.finished(), a); assert.equal(q.finished(), b); assert.equal(q.finished(), null);
});

test('a turn that was already running does not answer their request', () => {
  const q = errands(); const a = q.add('A'); q.sent(a, true); assert.equal(q.now(), null); assert.equal(q.finished(), null); assert.equal(q.finished(), a);
  // It can also end while the request is still on its way.
  const b = q.add('B'); assert.equal(q.finished(), null); q.sent(b, true); assert.equal(q.finished(), b);
});

test('a second request keeps its place when the first could not be sent', () => {
  const q = errands(); const a = q.add('A'); const b = q.add('B'); q.drop(a); q.sent(b, true); assert.equal(q.finished(), null); assert.equal(q.finished(), b);
  const c = q.add('C'); assert.equal(q.waiting(), false); q.sent(c, false); assert.equal(q.waiting(), true); assert.deepEqual(q.rest(), [c]); assert.equal(q.waiting(), false);
});
