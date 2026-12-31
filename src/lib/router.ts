import { useContext, useSyncExternalStore, type MouseEvent } from 'react';
import { arrive, At, entryNow, leave } from './place.ts';
const subs = new Set<() => void>(); const tell = () => { here = look(way); subs.forEach((f) => f()); };
/** A page they were on before this one. */
export interface Step { k: string; u: string }
/** How they got here: deeper in, back out, another page in the same place, or on the browser's own account, which brings its own picture. */
export type Way = 'in' | 'out' | 'swap' | 'none';
/** Where they are, and every page that lies under it. A new one each time they move. */
export interface Here { k: string; url: string; trail: Step[]; way: Way }
/** Every entry in the history has a name of its own and knows which of ours lie under it. */
const entry = () => (globalThis.history?.state ?? {}) as { k?: string; d?: number; l?: Step[] }; let n = 0; const named = () => `${Date.now().toString(36)}.${n++}`; const MOST = 40;
const at = () => location.pathname + location.search;
/** From the Home Screen of an iPhone the way back is kept here, in one single entry of the browser's. With entries of its own, iOS answers a swipe from the edge with a photo of the page as it once was, and holds that up for a second or two before the real page shows. There is no Back button there that would miss them. */
export const ownBack = () => (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;
let way: Way = 'none'; let asked = false; const look = (w: Way): Here => ({ k: entryNow(), url: at(), trail: entry().l ?? [], way: w });
if (globalThis.history) { history.scrollRestoration = 'manual'; if (!entry().k) history.replaceState({ k: named(), d: 0, l: [] }, ''); arrive(entry().k!, false); }
let here: Here = look('none');
addEventListener('popstate', (e) => { way = asked && !(e as (PopStateEvent & { hasUAVisualTransition?: boolean }) | undefined)?.hasUAVisualTransition ? 'out' : 'none'; asked = false; leave(); if (!entry().k) history.replaceState({ k: named(), d: 0, l: [] }, ''); arrive(entry().k!, true); tell(); });
/** The same page, only with another card pointed out on it. */
export const plain = (u: string) => { const [p, q = ''] = u.split('?'); const x = new URLSearchParams(q); x.delete('card'); return `${p}?${x}`; };
function step(to: string, replace: boolean, w: Way) {
  if (to === at()) return; /* Nothing leads back into a call: what is opened from there takes its place. */ if (plain(to) === plain(at()) || at().startsWith('/call/')) replace = true;
  way = w; leave(); const { k = named(), d = 0, l = [] } = entry(); const s = replace ? { k, d, l } : { k: named(), d: d + 1, l: [...l, { k, u: at() }].slice(-MOST) };
  replace || ownBack() ? history.replaceState(s, '', to) : history.pushState(s, '', to); arrive(s.k, false); tell();
}
export const go = (to: string, replace = false) => step(to, replace, replace ? 'swap' : 'in');
/** Back to where they came from; opened from a notification there is nowhere, so use the parent. */
export function back(parent = '/') {
  const { d = 0, l = [] } = entry(); const to = l.at(-1);
  if (ownBack() && to) { way = 'out'; leave(); history.replaceState({ k: to.k, d: l.length - 1, l: l.slice(0, -1) }, '', to.u); arrive(to.k, true); tell(); return; }
  // Entries from before the app kept its own are still the browser's.
  if (d > 0 && !(ownBack() && entry().l)) { asked = true; history.back(); return; }
  step(parent, true, 'out');
}
const hear = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** What Back leads to. */
export const under = () => entry().l?.at(-1)?.u;
export const useHere = () => useSyncExternalStore(hear, () => here, () => here);
export const usePath = () => { const own = useContext(At)?.url; const now = () => own ?? at(); return useSyncExternalStore(hear, now, now); };
export const useEntry = () => { const own = useContext(At)?.entry; const now = () => own ?? entryNow(); return useSyncExternalStore(hear, now, now); };
export const link = (to: string) => ({ href: to, onClick: (e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); } });

export const useParam = (name: string) => new URLSearchParams(usePath().split('?')[1] ?? '').get(name);
export const useCardParam = () => useParam('card');

/** Leaving the call screen hangs up. An alert for the topic they are talking in only brings its card onto the call; any other one waits for them to say so. */
export function fromAlert(url: string, talking: string): { go: string } | { stay: string } | { ask: string } {
  if (!talking) return { go: url };
  const [path, query = ''] = url.split('?'); const card = new URLSearchParams(query).get('card'); const call = `/call/${encodeURIComponent(talking)}`;
  let topic = ''; try { topic = decodeURIComponent(/^\/t\/([^/]+)$/.exec(path)?.[1] ?? ''); } catch {}
  return topic === talking ? { stay: card ? `${call}?card=${encodeURIComponent(card)}` : call } : { ask: url };
}
/** A phone turned sideways can cross this line, and the CSS changes layout at the same moment. */
const WIDE = '(min-width: 900px)';
const useMedia = (want: string) => useSyncExternalStore((f) => { const q = matchMedia(want); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, () => matchMedia(want).matches, () => matchMedia(want).matches);
export const isWide = () => matchMedia(WIDE).matches;
export const useWide = () => useMedia(WIDE);
/** Room for one more column beside an open chat. `full`: the design already has one there. */
export const useRoomy = (full = false) => useMedia(`(min-width: ${full ? 1800 : 1400}px)`);
/** What the keyboard leaves visible. Null while they are zoomed in: that also shrinks the visual viewport, and the app must not shrink with it. */
/** On the Home Screen, iOS sometimes measures the page without the strip behind the clock, which leaves a gap under the tabs. The real screen height is then the honest one. */
export function screenRoom(w: { iosApp: boolean; width: number; height: number; screenW: number; screenH: number }): number {
  const turned = w.width > w.height; const W = turned ? Math.max(w.screenW, w.screenH) : Math.min(w.screenW, w.screenH); const H = turned ? Math.min(w.screenW, w.screenH) : Math.max(w.screenW, w.screenH);
  return w.iosApp && Math.abs(W - w.width) < 1 && H > w.height && H - w.height <= 100 ? H : w.height;
}
/** `field`: a text box is in use. Without one the keyboard is on its way out, and the page takes its full height at once instead of jumping when it is gone. */
export function roomLeft(v: { height: number; offsetTop: number; scale: number }, full: number, real = full, field = true): { vh: number; kb: number; typing: boolean } | null {
  if (v.scale > 1.01) return null; if (!field && v.height < full - 120) v = { height: full, offsetTop: 0, scale: 1 };
  const typing = v.height < full - 120;
  return { vh: !typing && real > full ? real : v.height, kb: Math.max(0, Math.round(full - v.height - v.offsetTop)), typing };
}
