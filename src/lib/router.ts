import { useSyncExternalStore, type MouseEvent } from 'react';
import { arrive, entryNow, leave } from './place.ts';
const subs = new Set<() => void>();
/** Every entry in the history has a name of its own and knows how many of ours lie under it. */
const entry = () => (globalThis.history?.state ?? {}) as { k?: string; d?: number }; let n = 0; const named = () => `${Date.now().toString(36)}.${n++}`;
if (globalThis.history) { history.scrollRestoration = 'manual'; if (!entry().k) history.replaceState({ k: named(), d: 0 }, ''); arrive(entry().k!, false); }
/** The last move was a press in the app. A swipe from the edge, or the browser's own Back, brings its own picture, so nothing here moves as well. */
let pressed = false; let asked = false; export const byPress = () => pressed;
const tell = () => subs.forEach((f) => f());
addEventListener('popstate', (e) => { pressed = asked && !(e as (PopStateEvent & { hasUAVisualTransition?: boolean }) | undefined)?.hasUAVisualTransition; asked = false; leave(); if (!entry().k) history.replaceState({ k: named(), d: 0 }, ''); arrive(entry().k!, true); tell(); });
export function go(to: string, replace = false) { if (to === location.pathname + location.search) return; pressed = true; leave(); const { k = named(), d = 0 } = entry(); const at = replace ? { k, d } : { k: named(), d: d + 1 }; replace ? history.replaceState(at, '', to) : history.pushState(at, '', to); arrive(at.k, false); tell(); }
/** Back to where they came from; opened from a notification there is nowhere, so use the parent. */
export function back(parent = '/') { if ((entry().d ?? 0) > 0) { asked = true; history.back(); } else go(parent, true); }
export const usePath = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => location.pathname + location.search, () => location.pathname + location.search);
export const useEntry = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, entryNow, entryNow);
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
