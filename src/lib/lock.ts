import { create } from 'zustand';
import { LOCK_IDLE, type Lock, type LockAnswer } from '../../shared/lock.ts';
import { api, whenShut } from './api.ts';
import { isApp } from './push.ts';
import { beforeRestart } from './shell.ts';
import { talking, taping } from './voice.ts';

/** The PIN lock of this device. The computer keeps the PIN and checks it (server/lock.ts); here is only whether there is one, when it locks, and when it was last used. */
const KEY = 'pin'; /** When it was last used, in any tab. */ const SEEN = 'pin-seen'; /** The same, but gone when that page goes. */ const HERE = 'pin-here'; /** Opened since the app was started. */ const OPEN = 'pin-open';
const MIN = 60_000; const NEAR = MIN;
type Kept = Lock & { shut: boolean };
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private browsing: the computer still knows */ } };
const kept = (): Kept | null => { try { return JSON.parse(get(KEY) ?? 'null'); } catch { return null; } };
const opened = (v?: boolean) => { try { if (v === undefined) return sessionStorage.getItem(OPEN) === '1'; v ? sessionStorage.setItem(OPEN, '1') : sessionStorage.removeItem(OPEN); } catch { /* then it asks again */ } return false; };

/** Time is up: nothing was touched for as long as they chose. */
export const due = (after: number | null, seen: number, now: number) => after !== null && now - seen >= (after || LOCK_IDLE) * MIN;
/** Whether to ask for the PIN as the page starts. A page that only starts again, for an update, does not ask. Another tab of a browser does not either while the first is in use. */
export const asks = (k: Kept | null, w: { opened: boolean; seen: number; here: number; app: boolean; now: number }) => !!k && (k.shut || due(k.after, w.seen, w.now) || !(w.opened || (!w.app && w.now - w.here < NEAR)));

interface State { lock: Lock | null; shut: boolean }
const first = kept(); const start = typeof document !== 'undefined' && asks(first, { opened: opened(), seen: Number(get(SEEN)), here: Number(get(HERE)), app: !!globalThis.matchMedia && isApp(), now: Date.now() });
export const useLock = create<State>(() => ({ lock: first && { after: first.after }, shut: start }));
const now = useLock.getState; export const isShut = () => now().shut;

/** What the computer was told last. Opening waits for it, or the lock would land after the PIN and shut it again. */
let told: Promise<unknown> = Promise.resolve(); let telling: AbortController | null = null; let free: (() => void)[] = [];
/** Resolves once it is open. What was asked for meanwhile goes on from there, so nothing they sent is lost. */
const whenOpen = () => new Promise<void>((ok) => { if (!now().shut) ok(); else free.push(ok); });
const look = () => { const r = globalThis.document?.documentElement; r?.toggleAttribute?.('data-shut', now().shut); };
function set(s: Partial<State>, save = true) {
  useLock.setState(s); const n = now(); look(); opened(!!n.lock && !n.shut);
  if (save) put(KEY, n.lock && JSON.stringify({ after: n.lock.after, shut: n.shut } satisfies Kept));
  if (!n.shut) { const all = free; free = []; for (const f of all) f(); }
}
const tell = () => { const t = (telling = new AbortController()); told = fetch('/api/lock/now', { method: 'POST', credentials: 'same-origin', keepalive: true, signal: t.signal }).catch(() => {}); };
/** One sent as the phone fell asleep can hang for a minute. */
const heard = async () => { const t = setTimeout(() => telling?.abort(), 1500); await told; clearTimeout(t); };
let last = 0; const mark = () => { const t = Date.now(); if (t - last < 1000) return; last = t; put(SEEN, String(t)); put(HERE, String(t)); };

export function lockNow() { const s = now(); if (!s.lock || s.shut) return; document.querySelectorAll<HTMLMediaElement>('video, audio').forEach((m) => m.pause()); set({ shut: true }); tell(); }
const openUp = (lock: Lock | null) => { last = 0; mark(); set({ lock, shut: false }); };
/** Null when it opened. */
export async function tryPin(pin: string): Promise<Extract<LockAnswer, { ok: false }> | null> { await heard(); const r = await api<LockAnswer>('/api/lock/open', { json: { pin } }); if (!r.ok) return r; openUp(r.lock); return null; }
/** They got in another way, and the PIN is gone with it. */
export const pinGone = () => openUp(null);
/** What the computer says about this device each time the app starts, and after every change. */
export function followLock(l: Lock | null | undefined) { if (l === undefined || now().shut) return; last = 0; if (l) mark(); set({ lock: l }); }
/** Signed out: there is nothing left to lock. */
export function forgetLock() { set({ lock: null, shut: false }); put(SEEN, null); put(HERE, null); }

/** On a call, recording, or watching something: that is use too, although nothing is touched. */
const inUse = () => !!talking.topic || taping.n > 0 || [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some((m) => !m.paused && !m.ended && !m.muted);
const check = () => { const s = now(); if (!s.lock || s.shut || talking.topic) return; if (due(s.lock.after, Number(get(SEEN)), Date.now())) lockNow(); };
whenShut({ shut: isShut, refused: () => { if (!now().shut) set({ lock: now().lock ?? { after: null }, shut: true }); }, opened: whenOpen });

if (typeof document !== 'undefined') {
  look(); if (start) { set({ shut: true }); tell(); } else if (first) { mark(); opened(true); }
  let leaving = false; beforeRestart(() => { leaving = true; });
  const used = () => { const s = now(); if (!s.lock || s.shut) return; check(); if (!now().shut) mark(); };
  for (const e of ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']) addEventListener(e, used, { capture: true, passive: true });
  setInterval(() => { if (!now().lock || now().shut) return; if (document.visibilityState === 'visible' && inUse()) mark(); check(); }, 5000);
  document.addEventListener('visibilitychange', () => {
    const s = now(); const away = document.visibilityState !== 'visible';
    // iOS takes a picture of the app as it goes, and shows it between the others. With a lock on, there is nothing in that picture.
    document.documentElement.toggleAttribute?.('data-away', away && !!s.lock && !talking.topic); if (!s.lock || s.shut) return;
    if (away && s.lock.after === 0 && !talking.topic && !leaving) lockNow(); else check();
  });
  addEventListener('pagehide', () => put(HERE, null));
  // Locked or opened in one tab is locked or opened in all of them: to the computer they are one device.
  addEventListener('storage', (e) => { if (e.key !== KEY) return; const k = kept(); set({ lock: k && { after: k.after }, shut: !!k?.shut }, false); });
}
