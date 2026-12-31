import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
/** Which visit a page on the phone belongs to. The page they came from stays alive under the open one, and there the address is no longer its own. `again`: drawn anew for a visit they go back to. */
export const At = createContext<{ url: string; entry: string; again: boolean } | null>(null);
/** How far a page was scrolled. In a chat, where things above can still grow, it is the message at the top and how far that one had moved. */
interface Spot { top: number; left: number; id?: string; off?: number; /** Which one it was. */ el?: WeakRef<Element> }
/** What a page looked like, kept with its own entry in the browser's history, so Back finds it as they left it. A new visit starts fresh. In memory only. */
interface Stay { spots: Map<string, Spot>; said: Map<string, unknown> }
const MOST = 60; const NEAR_END = 90; const PATIENCE = 4000;
const stays = new Map<string, Stay>(); let now = ''; let back = false; /** The chat has yet to be put back. */ let feed = false; let old = new WeakSet<Element>(); let kept = new WeakSet<Element>(); let letGo = () => {};
const stay = (k: string) => { let s = stays.get(k); if (!s) { stays.set(k, (s = { spots: new Map(), said: new Map() })); if (stays.size > MOST) stays.delete(stays.keys().next().value!); } return s; };

const SCROLLS = '.app .scroll, .app .chips, .app .crewline';
/** Everything that scrolls on the page, or in one part of it. A page lying under the open one never went away, so it is left alone.
    Sheets are drawn elsewhere and close by themselves. */
function boxes(root?: Element): [string, HTMLElement, last: boolean][] {
  const n = new Map<string, number>(); const all = [...(root ?? document).querySelectorAll<HTMLElement>(SCROLLS)].filter((el) => root || !el.closest('.lay[data-off]')).map((el): [string, HTMLElement] => {
    const kind = `${el.closest('aside') ? 'side' : 'main'} ${el.matches('.feed') ? 'feed' : el.matches('.scroll') ? 'scroll' : 'strip'}`; const i = n.get(kind) ?? 0; n.set(kind, i + 1); return [`${kind} ${i}`, el];
  });
  const page = all.findLast(([k]) => k.startsWith('main') && !k.includes('strip'))?.[1]; return all.map(([k, el]) => [k, el, el === page]);
}
/** Just before the page goes away. */
export function leave() {
  letGo(); back = false; old = new WeakSet(); kept = new WeakSet(document.querySelectorAll(`.lay.base[data-off] :is(${SCROLLS})`)); const spots = new Map<string, Spot>();
  for (const [k, el] of boxes()) {
    old.add(el); if (!k.includes('feed')) { if (el.scrollTop > 0 || el.scrollLeft > 0) spots.set(k, { top: el.scrollTop, left: el.scrollLeft, el: new WeakRef(el) }); continue; }
    if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END) continue; // at the newest line, and that is where it opens anyway
    const edge = el.getBoundingClientRect().top; const first = [...el.querySelectorAll<HTMLElement>('[data-re]')].find((x) => x.getBoundingClientRect().bottom > edge); spots.set(k, { top: el.scrollTop, left: 0, ...(first ? { id: first.dataset.re, off: first.getBoundingClientRect().top - edge } : {}) });
  }
  const s = stay(now); stays.delete(now); stays.set(now, s); s.spots = spots; for (const [name, v] of live) if (!v.of || v.of === now) s.said.set(name, v.last.current);
}
/** `again`: they have been on this one before and went back or forward to it. */
export function arrive(k: string, again: boolean) { now = k; back = again && stays.has(k); feed = back && [...stays.get(k)!.spots.keys()].some((x) => x.startsWith('main feed')); }
/** While the finger pulls the open page aside, the one before it is drawn as if they were back on it already. */
export function asIf(k: string, draw: () => void) { const was = [now, back, feed] as const; arrive(k, true); back = true; try { draw(); } finally { [now, back, feed] = was; } }
/** Which entry this is. Two of them can have the same address. */
export const entryNow = () => now;
/** Something on the open page. A page that lies under it can show the same card. */
export const inOpen = (id: string) => document.querySelector<HTMLElement>(`.lay:not([data-off]) #${CSS.escape(id)}`);
/** They came back to this page, so it is put as they left it and nothing else may move it. With `chat`: they had scrolled up in this chat, and it is still being put there. */
export const returned = (chat = false) => (chat ? feed : back);

/** The same for a page that was drawn anew under the finger, once: when they let go, `hold` takes over. */
export function putBack(k: string, root: Element) {
  const spots = stays.get(k)?.spots; if (!spots?.size) return;
  for (const [name, el] of boxes(root)) { const s = spots.get(name); if (!s) continue; if (s.id === undefined) { el.scrollTop = s.top; el.scrollLeft = s.left; continue; } const at = el.querySelector(`[data-re="${CSS.escape(s.id)}"]`); if (at) el.scrollTop += at.getBoundingClientRect().top - el.getBoundingClientRect().top - s.off!; }
}
/** Puts the page back before it is painted, and keeps it there while the rest of it comes in. The first touch ends that. */
export function hold() {
  letGo(); if (!back) return; const spots = stays.get(now)!.spots; if (!spots.size) return; const app = document.querySelector('.app'); if (!app) return;
  const seen = new WeakSet<Element>(); const missing = new Set<HTMLElement>();
  const put = () => {
    for (const [k, el, page] of boxes()) {
      // A list that stayed on screen beside the page is where they want it now.
      const s = spots.get(k); if (!s || (kept.has(el) && s.el?.deref() === el) || (old.has(el) && !page)) continue;
      for (const x of [el, ...el.children]) if (!seen.has(x)) { seen.add(x); sizes.observe(x); }
      if (s.id === undefined) { if (el.scrollTop !== s.top) el.scrollTop = s.top; if (el.scrollLeft !== s.left) el.scrollLeft = s.left; continue; }
      const at = el.querySelector(`[data-re="${CSS.escape(s.id)}"]`); if (!at) { missing.add(el); continue; }
      missing.delete(el); const off = at.getBoundingClientRect().top - el.getBoundingClientRect().top - s.off!; if (Math.abs(off) >= 1) el.scrollTop += off;
    }
  };
  const sizes = new ResizeObserver(put); const parts = new MutationObserver(put); const hands = ['touchstart', 'pointerdown', 'wheel', 'keydown'] as const;
  const stop = () => { feed = false; clearTimeout(t); sizes.disconnect(); parts.disconnect(); for (const h of hands) removeEventListener(h, stop, true); letGo = () => {}; };
  // That message is no longer in what the chat shows, so the newest line it is.
  const t = setTimeout(() => { stop(); for (const el of missing) el.scrollTop = el.scrollHeight; }, PATIENCE);
  letGo = stop; for (const h of hands) addEventListener(h, stop, { capture: true, passive: true });
  put(); parts.observe(app, { childList: true, subtree: true });
}
/** What is on screen now. A page can stay while the address moves on (an alert about the chat they are in), so its choices are written down for the entry it is left from. */
const live = new Map<string, { last: { current: unknown }; of?: string }>();
/** Like useState, for what they chose on a page (a tab, a filter, a search): still there when they come back to it. */
export function useStay<T>(name: string, start: T) {
  const at = useContext(At); const of = at?.entry; const [v, set] = useState<T>(() => { const said = (at ? at.again : back) ? stays.get(of ?? now)?.said : undefined; return said?.has(name) ? (said.get(name) as T) : start; }); const last = useRef(v);
  useLayoutEffect(() => { const mine = { last, of }; live.set(name, mine); return () => { if (live.get(name) === mine) live.delete(name); }; }, [name, of]);
  const put = useCallback((n: T | ((was: T) => T)) => { last.current = typeof n === 'function' ? (n as (was: T) => T)(last.current) : n; stay(of ?? now).said.set(name, last.current); set(last.current); }, [name, of]);
  return [v, put] as const;
}
export const forgetStays = () => { letGo(); stays.clear(); back = false; feed = false; };
