import { api } from './api.ts';
import { hold } from './shell.ts';
import { micName, openMic } from './mic.ts';
import { isIOS } from './push.ts';
export interface Recorder { stop(): Promise<Blob>; cancel(): void; level(): number; /** What it records from. */ mic: string; /** The one that was picked, if that did not open. */ missed: string; /** Nothing but silence so far, and at least this many tenths of a second of it. */ silent(least?: number): boolean }
/** How many voice notes are being recorded right now. */ export const taping = { n: 0 };
const hushed = new WeakMap<Blob, string>();
/** The microphone a recording came from, if it holds no sound at all. */
export const silentFrom = (b: Blob) => hushed.get(b) ?? null;
/** Speech is far louder than this, also from across a room. */
const HUSH = 0.004;
/** Records one voice note. iPhone gives mp4, Chrome webm; both go up as they are. Null when they left before the microphone opened. */
export async function record(still: () => boolean = () => true): Promise<Recorder | null> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
  const { stream, missed } = await openMic({ echoCancellation: true, noiseSuppression: true });
  if (!still()) { stream.getTracks().forEach((t) => t.stop()); return null; }
  const type = formats(navigator.userAgent).find((t) => MediaRecorder.isTypeSupported(t)); const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const parts: Blob[] = []; rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; rec.start(1000); const m = meter(stream); const free = hold(); taping.n++; let on = true; const mic = micName(stream.getAudioTracks()[0]?.label ?? '') || 'the microphone';
  let peak = 0; let heard = 0; const ear = setInterval(() => { const p = m.peak(); if (p === null) return; heard++; peak = Math.max(peak, p); }, 100); const silent = (least = 20) => heard >= least && peak < HUSH;
  const end = () => { clearInterval(ear); free(); if (on) taping.n--; on = false; stream.getTracks().forEach((t) => t.stop()); m.close(); };
  let done = false; // a finished note must survive the screen letting go of it
  return { level: m.level, mic, missed, silent, cancel() { if (done) return; done = true; rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); end(); }, stop: () => new Promise((ok) => { done = true; rec.onstop = () => { const b = new Blob(parts, { type: rec.mimeType || 'audio/mp4' }); if (silent()) hushed.set(b, mic); end(); ok(b); }; if (rec.state === 'inactive') rec.onstop(new Event('stop')); else rec.stop(); }) };
}
export function meter(stream: MediaStream) {
  const ac = new AudioContext(); if (ac.state === 'suspended') void ac.resume?.().catch(() => {}); const an = ac.createAnalyser(); an.fftSize = 512; const src = ac.createMediaStreamSource(stream); src.connect(an); const buf = new Uint8Array(an.fftSize); const wide = ac.createAnalyser(); wide.fftSize = 4096; src.connect(wide); const far = new Float32Array(wide.fftSize);
  return { close: () => void ac.close().catch(() => {}), /** Loudest moment of the last tenth of a second. Null while the browser is not listening yet, which is not silence. */ peak: () => { if (ac.state !== 'running') return null; wide.getFloatTimeDomainData(far); let p = 0; for (const x of far) p = Math.max(p, Math.abs(x)); return p; }, level: () => { an.getByteTimeDomainData(buf); let s = 0; for (const b of buf) s += (b - 128) ** 2; return Math.min(1, Math.sqrt(s / buf.length) / 34); } };
}
export async function transcribe(b: Blob, signal?: AbortSignal): Promise<string> { const f = new FormData(); f.append('audio', b, b.type.includes('webm') ? 'note.webm' : 'note.m4a'); return (await api<{ text: string }>('/api/voice/transcribe', { form: f, signal })).text; }
/** Chrome says yes to mp4 too, but what it puts inside is not what an m4a file normally holds. */
export const formats = (ua: string) => { const mp4 = ['audio/mp4']; const webm = ['audio/webm;codecs=opus', 'audio/webm']; return /Chrome\//.test(ua) ? [...webm, ...mp4] : [...mp4, ...webm]; };
/** Shown while the browser waits for an answer. A question that is missed would otherwise look like a dead button. */
export const micAsk = () => (isIOS() ? 'Choose Allow to start' : 'Choose Allow at the top of the window');
export function micError(e: unknown): string {
  const { name = '', message = '' } = (e ?? {}) as Error;
  if (name === 'NotFoundError') return 'No microphone found.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  if (name !== 'NotAllowedError') return message || 'Could not start the microphone.';
  if (isIOS()) return 'The microphone was not allowed. Press again and choose Allow. If nothing asks, close Hermes and open it again.';
  if (/system/i.test(message)) return "This computer does not let your browser use the microphone. Allow it in the computer's privacy settings.";
  if (/dismissed/i.test(message)) return 'The microphone was not allowed yet. Press again and choose Allow.';
  return "The microphone is blocked for Hermes. Allow it in your browser's settings for this site.";
}

export type Said = { id: string; role: 'you' | 'assistant'; text: string };
/** One phone call and everything it holds open. `over` is final: whatever is still on its way when they hang up is closed as it arrives. */
export interface Talk { topicId: string; over: boolean; muted: boolean; mic: MediaStream | null; pc: RTCPeerConnection | null; dc: RTCDataChannel | null; meters: ReturnType<typeof meter>[]; wake: { release(): Promise<void>; released?: boolean } | null; callId: string; began: number; said: Said[] }
export const newTalk = (topicId: string): Talk => ({ topicId, over: false, muted: false, mic: null, pc: null, dc: null, meters: [], wake: null, callId: '', began: 0, said: [] });
export function mute(t: Talk, v: boolean) { t.muted = v; t.mic?.getAudioTracks().forEach((x) => { x.enabled = !v; }); }
export function hangUp(t: Talk) {
  t.over = true; t.dc?.close(); t.pc?.close(); t.mic?.getTracks().forEach((x) => x.stop()); t.meters.forEach((x) => x.close()); void t.wake?.release().catch(() => {});
  t.dc = t.pc = t.mic = t.wake = null; t.meters = [];
  if (!t.callId) return;
  const body = JSON.stringify({ callId: t.callId, seconds: t.began ? Math.round((Date.now() - t.began) / 1000) : 0, transcript: t.said.map(({ role, text }) => ({ role, text })) }); t.callId = '';
  // keepalive lets this outlive a page that is being closed; browsers refuse it above 64 KB.
  void fetch('/api/voice/end', { method: 'POST', body, headers: { 'content-type': 'application/json' }, credentials: 'same-origin', keepalive: new Blob([body]).size < 60_000 }).catch(() => {});
}
/** The system drops the lock each time the page is hidden, so this runs again whenever they come back. */
export async function stayAwake(t: Talk) {
  if (t.over || document.visibilityState !== 'visible' || (t.wake && !t.wake.released)) return;
  const w = await (navigator as any).wakeLock?.request('screen').catch(() => null); if (!w) return;
  if (t.over || (t.wake && !t.wake.released)) void w.release().catch(() => {}); else t.wake = w;
}
/** Opens a call. False when they hung up on the way; then nothing is left open and no session is kept. */
export async function dial(t: Talk, on: { track(s: MediaStream): void; state(s: RTCPeerConnectionState): void; message(raw: string): void; /** The microphone that was picked did not open; this is the one that did. */ missed?(name: string, now: string): void }): Promise<{ dialect: 'legacy' | 'ga'; briefing: string | null } | false> {
  const gone = () => { if (t.over) hangUp(t); return t.over; };
  const m = await openMic({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }); t.mic = m.stream; if (gone()) return false; if (m.missed) on.missed?.(m.missed, micName(m.stream.getAudioTracks()[0]?.label ?? ''));
  mute(t, t.muted); const p = t.pc = new RTCPeerConnection(); t.mic.getTracks().forEach((x) => p.addTrack(x, t.mic!)); t.meters.push(meter(t.mic));
  p.ontrack = (e) => { if (t.over) return; t.meters.push(meter(e.streams[0])); on.track(e.streams[0]); };
  p.onconnectionstatechange = () => { if (!t.over) on.state(p.connectionState); };
  const d = t.dc = p.createDataChannel('oai-events'); d.onmessage = (e) => { if (!t.over) on.message(String(e.data)); };
  const offer = await p.createOffer(); if (gone()) return false; await p.setLocalDescription(offer); if (gone()) return false;
  await new Promise<void>((ok) => { if (p.iceGatheringState === 'complete') return ok(); const w = setTimeout(ok, 2000); p.onicegatheringstatechange = () => { if (p.iceGatheringState === 'complete') { clearTimeout(w); ok(); } }; }); if (gone()) return false;
  const r = await api<{ sdp: string; callId: string; dialect: 'legacy' | 'ga'; briefing: string | null }>('/api/voice/session', { json: { sdp: p.localDescription!.sdp, topicId: t.topicId } });
  t.callId = r.callId; if (gone()) return false;
  await p.setRemoteDescription({ type: 'answer', sdp: r.sdp }); return gone() ? false : r;
}

export interface Errand { item: string; note: string; sent: boolean; skip: number; behind: boolean; ended: boolean }
/** What they asked for during one call. Hermes works through them in order, so each finished turn answers the oldest one. */
export function errands() {
  const q: Errand[] = [];
  return {
    add(item: string) { const e: Errand = { item, note: '', sent: false, skip: 0, behind: q.length > 0, ended: false }; q.push(e); return e; },
    /** `busy`: a turn was already running when this went in. Unless it was one of ours, or it ended meanwhile, its answer belongs to someone else. */
    sent(e: Errand, busy: boolean) { e.sent = true; if (busy && !e.behind && !e.ended) e.skip = 1; },
    drop(e: Errand) { const i = q.indexOf(e); if (i < 0) return; q.splice(i, 1); if (!i && q[0]) q[0].behind = false; },
    /** One turn ended. Returns the request it answers, if any. */
    finished(): Errand | null { const e = q[0]; if (!e) return null; if (!e.sent) { e.ended = true; return null; } if (e.skip) { e.skip--; return null; } return q.shift()!; },
    /** The one Hermes is on now. */
    now: (): Errand | null => (q[0]?.sent && !q[0].skip ? q[0] : null),
    first: (): Errand | null => q[0] ?? null,
    waiting: () => q.length > 0 && q.every((e) => e.sent),
    /** Everything left, when Hermes has gone quiet and no more turns are coming. */
    rest: () => q.splice(0),
  };
}
/** The topic they are on a call about right now, or empty. */
export const talking = { topic: '' };
