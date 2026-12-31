import { Activity, createContext, memo, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { asIf, At, putBack } from '../lib/place.ts';
import { back, ownBack, plain, type Here, type Way } from '../lib/router.ts';
import { asLeft, drag, ground, move, moving, settle, type Kind } from '../lib/slide.ts';
import { Under } from './kit.tsx';

/** Draws whatever belongs to an address. Handed down by the app, so that this does not need to know every page. */
export const Draws = createContext<ComponentType<{ url: string }>>(() => null);
/** Where they are. `away`: something else, a call, lies over all of it. */
export const Where = createContext<{ here: Here; away: boolean }>({ here: { k: '', url: '/', trail: [], way: 'none' }, away: false });

/** A page that is alive. `again`: they were on it before, so it opens as they left it. */
interface Layer { id: string; k: string; url: string; again: boolean }
interface Now { here: Here | null; all: Layer[]; at: string; /** On its way off the screen, or going under. */ from: string | null; kind: Kind | null; /** The first page, on a new visit to it. */ anew?: boolean; /** The open page slept until now. */ woke?: boolean }
/** The chats, or whatever a design has as its first page. */
const HOME = 'home'; /** Pages kept alive besides that one and the open one. */ const KEEP = 3;
/** Never kept: what it shows goes with the page. */ const GONE = /^\/(vault|share)$/;
const TABS = ['/', '/inbox', '/today', '/files', '/more']; const pathOf = (u: string) => u.split('?')[0]; /** Opened for one chat only, a page such as the files is no longer a tab but one step further in. */ const tab = (u: string) => TABS.indexOf(plain(u).replace(/\?$/, ''));
export function wayOf(way: Way, from: string, to: string): Kind | null {
  if (way === 'none') return null; const [a, b] = [tab(from), tab(to)];
  // From one tab to another nothing lies over anything, so they stand side by side.
  if (a >= 0 && b >= 0) return b > a ? 'right' : 'left'; if (way === 'swap' || (way === 'in' ? b : a) >= 0) return 'fade'; return way;
}
const place = (url: string, k: string, flat: (path: string) => boolean) => (flat(pathOf(url)) ? HOME : `${k}|${pathOf(url)}`);
/** What stays alive after a move: the open page, what lies under it, and until it is off the screen also the one they left. */
export function step(was: Now, here: Here, flat: (path: string) => boolean, still: boolean, /** A big screen shows one page and keeps none. */ alone = false): Now {
  const old = new Map(was.all.map((l) => [l.id, l])); const at = place(here.url, here.k, flat); const all = new Map<string, Layer>();
  for (const s of here.trail) { const id = place(s.u, s.k, flat); const l = alone || GONE.test(pathOf(s.u)) ? undefined : old.get(id); if (l) { all.delete(id); all.set(id, { ...l, k: s.k, url: s.u }); } }
  const has = old.get(at); all.delete(at); const spare = [...all.keys()].filter((id) => id !== HOME); for (const id of spare.slice(0, Math.max(0, spare.length - KEEP))) all.delete(id);
  const gone = was.at !== at ? old.get(was.at) : undefined; const kind = gone && !still && !alone ? wayOf(here.way, gone.url, here.url) : null; const mine: Layer = has ? { ...has, k: here.k, url: here.url } : { id: at, k: here.k, url: here.url, again: here.way === 'out' || here.way === 'none' };
  const list = [...all.values()]; if (kind && gone && !all.has(gone.id)) { if (here.way === 'out') list.push(mine, gone); else list.push(gone, mine); } else list.push(mine);
  // The first page keeps the first place: what is moved about in the page loses how far it was scrolled.
  list.sort((a, b) => Number(b.id === HOME) - Number(a.id === HOME)); return { here, all: list, at, from: kind ? was.at : null, kind, anew: at === HOME && !!gone && (here.way === 'in' || here.way === 'swap'), woke: at !== HOME && !!has && was.at !== at };
}
/** Once nothing moves any more, only what lies under the open page is left. */
export function settled(n: Now, flat: (path: string) => boolean): Now { const under = new Set(n.here!.trail.filter((s) => !GONE.test(pathOf(s.u))).map((s) => place(s.u, s.k, flat))); return { ...n, all: n.all.filter((l) => l.id === n.at || under.has(l.id)), from: null, kind: null }; }
const One = memo(function One({ url, dress }: { url: string; dress: (page: ReactNode, url: string) => ReactNode }) { const Page = useContext(Draws); return dress(<Page url={url} />, url); }, (a, b) => a.url === b.url && a.dress === b.dress);
const asIs = (page: ReactNode) => page;

/** Everything they can go back to, one page over the other. On a phone the page they came from stays as it is under the open one, so Back shows that very same page: nothing is drawn, loaded or scrolled again. What lies there is asleep, though: it reads nothing, records nothing and marks nothing as seen.
    The open page is found at the same spot in both layouts, so turning the phone keeps it. */
export function Stack({ wide, list, beside, rest, dress = asIs, flat = (p) => p === '/' }: { wide: boolean; /** The first page on a phone, given the address it stands for. */ list: (url: string) => ReactNode; /** Next to a chat on a big screen. */ beside?: ReactNode; /** There, when nothing is open. */ rest: ReactNode; /** What a design puts around a page. Has to stay the same function. */ dress?: (page: ReactNode, url: string) => ReactNode; /** The addresses that the first page answers for itself. */ flat?: (path: string) => boolean }) {
  const { here, away } = useContext(Where); const [, draw] = useReducer((n: number) => n + 1, 0); const now = useRef<Now>({ here: null, all: [], at: '', from: null, kind: null }); const turned = useRef(wide); const boxes = useRef(new Map<string, HTMLDivElement>()); const peek = useRef<string | null>(null); const held = useRef<ReturnType<typeof drag> | null>(null); const pulled = useRef<ReturnType<typeof drag> | null>(null);
  // Under a call the page is still to be seen for a moment, and then goes to sleep like any other.
  const [slept, sleep] = useState(false); useEffect(() => { if (!away) return sleep(false); const t = setTimeout(() => sleep(true), 320); return () => clearTimeout(t); }, [away]); const asleep = away && slept;
  // Opened straight from an alert there is no list yet, and drawing one would only hold the chat up.
  if (now.current.here !== here) { now.current = step(now.current, here, flat, !!held.current, wide); peek.current = null; }
  if (turned.current !== wide) { turned.current = wide; now.current = { ...now.current, all: now.current.all.filter((l) => l.id === now.current.at), from: null, kind: null }; }
  const { all, at, from, kind } = now.current; /* The bar with the tabs is there on every page but a chat. */ const tabbed = (url: string) => { const p = pathOf(url); return !/^\/(t|archive)\//.test(p) || flat(p); };
  useLayoutEffect(() => {
    const el = boxes.current.get(at); if (!el) return; held.current = null; settle(); pulled.current?.clear(); pulled.current = null; el.parentElement?.toggleAttribute('data-solid', !wide && !!ground(el.parentElement));
    if (now.current.anew) for (const s of el.querySelectorAll('.scroll')) s.scrollTop = 0; // a new visit starts at the top
    if (now.current.woke) asLeft(el);
    const other = from && boxes.current.get(from); if (!kind || !other) return; let on = true;
    // Drawn at once and not when React gets to it: in between there would be a picture with both pages in it.
    const url = (id: string) => all.find((l) => l.id === id)?.url ?? '/'; move(kind, el, other, { from: tabbed(url(from!)), to: tabbed(url(at)) }, () => { if (!on || now.current.here !== here) return; now.current = settled(now.current, flat); flushSync(draw); }); return () => { on = false; };
  }, [here]);
  useLayoutEffect(() => () => settle(), []);
  // What they left goes quiet at once, though it can still be seen for a moment.
  useLayoutEffect(() => { for (const [id, el] of boxes.current) if (id !== at) { for (const m of el.querySelectorAll<HTMLMediaElement>('audio, video')) m.pause(); const f = document.activeElement; if (f instanceof HTMLElement && el.contains(f)) f.blur(); } }, [at]);
  // A page on its way out can still be seen for a moment, and a second tap must not land on it.
  useEffect(() => { const no = (e: Event) => { if ((e.target as Element).closest?.('.lay[data-off]')) { if (e.cancelable) e.preventDefault(); e.stopPropagation(); } }; const on = ['click', 'touchend'] as const; for (const t of on) document.addEventListener(t, no, { capture: true, passive: false }); return () => { for (const t of on) document.removeEventListener(t, no, true); }; }, []);
  useSwipeBack(!wide && !away, () => {
    if (moving()) settle(); const n = now.current; const el = boxes.current.get(n.at); if (!el) return null; const s = n.here!.trail.at(-1); const up = el.querySelector<HTMLElement>('.bar [data-parent]')?.dataset.parent; const u = s?.u ?? up; if (!u || u.startsWith('/call/')) return null; const k = s?.k ?? n.here!.k; const id = place(u, k, flat); if (id === n.at) return null;
    const fresh = !n.all.some((l) => l.id === id); if (fresh) { const l: Layer = { id, k, url: u, again: !!s }; now.current = { ...n, all: id === HOME ? [l, ...n.all] : [...n.all.filter((x) => x.id !== n.at), l, n.all.find((x) => x.id === n.at)!] }; }
    peek.current = id; const show = () => flushSync(draw); s ? asIf(k, show) : show(); const below = boxes.current.get(id) ?? null; if (below && s && (fresh || id !== HOME)) putBack(k, below); if (below && !fresh && id !== HOME) asLeft(below);
    const d = drag(el, below, { from: tabbed(n.all.find((x) => x.id === n.at)!.url), to: tabbed(u) }); pulled.current = d; const here0 = n.here; const same = () => now.current.here === here0 && pulled.current === d; const drop = () => { d.clear(); pulled.current = null; };
    const as = () => { drop(); peek.current = null; if (fresh) now.current = { ...now.current, all: now.current.all.filter((x) => x.id !== id) }; flushSync(draw); };
    return { wide: d.wide, at: d.at, live: same, begin: () => { el.toggleAttribute('data-pulled', true); /* The keyboard goes at once, or the bar would only come back after it. */ const f = document.activeElement; if (f instanceof HTMLElement && el.contains(f)) { f.blur(); visualViewport?.dispatchEvent(new Event('resize')); } }, put: (x: number) => { if (same()) d.put(x); }, leave: () => { if (same()) as(); }, letGo: (off: boolean, v: number) => { el.removeAttribute('data-pulled'); if (same()) d.letGo(off, v, () => {
      if (!same()) return; if (!off) return as(); held.current = d; flushSync(() => back(up ?? '/')); if (same()) { held.current = null; drop(); } }); } };
  });
  const shown = (id: string) => id === at || id === from || id === peek.current; const kept = useRef(new Map<string, { at: { url: string; entry: string; again: boolean }; ref: (e: HTMLDivElement | null) => void }>()); for (const id of kept.current.keys()) if (!all.some((l) => l.id === id)) kept.current.delete(id);
  const of = (l: Layer) => { let c = kept.current.get(l.id); if (!c) kept.current.set(l.id, (c = { at: { url: '', entry: '', again: l.again }, ref: (e) => { if (e) boxes.current.set(l.id, e); else boxes.current.delete(l.id); } })); if (c.at.url !== l.url || c.at.entry !== l.k) c.at = { url: l.url, entry: l.k, again: l.again }; return c; };
  return <>{wide && beside}{!wide && <i key="shade" className="shade" aria-hidden="true" />}{(wide ? all.filter((l) => l.id === at) : all).map((l) => { const under = l.id !== at; const seen = shown(l.id); const me = of(l); const first = l.id === HOME; return <div key={l.id} ref={me.ref} className={first ? 'lay base' : 'lay'} data-wide={wide || undefined} data-off={under || undefined} data-under={(under && !seen) || undefined} inert={under && !seen}>
    <Under.Provider value={under || away}><At.Provider value={me.at}>{first ? (wide ? (pathOf(l.url) === '/' ? rest : <One url={l.url} dress={dress} />) : list(l.url)) : <Activity mode={seen && !asleep ? 'visible' : 'hidden'}><One url={l.url} dress={dress} /></Activity>}</At.Provider></Under.Provider></div>; })}</>;
}

/** From the left edge the open page follows the finger, and the one they came from is there below it. Only from the Home Screen: in a browser this swipe is the browser's own. */
const EDGE = 26; const SLIP = 8;
interface Pull { put: (d: number) => void; wide: number; at: () => number; /** Whether it still belongs to what is on the screen. */ live: () => boolean; begin: () => void; /** It was no swipe after all. */ leave: () => void; letGo: (off: boolean, v: number) => void }
function useSwipeBack(on: boolean, reveal: () => Pull | null) {
  const run = useRef(reveal); run.current = reveal;
  useEffect(() => {
    if (!on || !ownBack()) return; let from: { x: number; y: number; id: number; to: EventTarget | null; edge: boolean } | null = null; let now: Pull | null = null; let last: { x: number; t: number }[] = []; let hush = 0;
    // The page before is put under the open one as soon as the finger touches the edge or the key that goes back. Drawing it takes a moment, and it has to be there when the finger moves.
    let soon: Pull | null = null; let rest: ReturnType<typeof setTimeout> | undefined; const leave = () => { clearTimeout(rest); const s = soon; soon = null; if (s?.live()) s.leave(); };
    // Heard on what they touched, not on the page: that may be drawn anew under the finger, and then nothing more would reach the page.
    const ears = (to: EventTarget | null, add: boolean) => { for (const [n, f] of [['touchmove', go], ['touchend', end], ['touchcancel', end]] as const) add ? to?.addEventListener(n, f as EventListener, { passive: true }) : to?.removeEventListener(n, f as EventListener); }; let mute = false;
    const done = () => { ears(from?.to ?? null, false); from = null; clearTimeout(rest); /* A tap comes right after, and what is under the page is what it goes to. */ if (soon) rest = setTimeout(leave, 150); };
    const start = (e: TouchEvent) => {
      if (now) return; if (from) done(); const t = e.touches[0]; const el = e.target as Element; if (e.touches.length !== 1 || !el.closest?.('.app > main') || document.querySelector('dialog[open]')) return;
      const edge = t.clientX <= EDGE; if (!edge && !el.closest('.bar [data-parent]')) return; clearTimeout(rest); if (soon && !soon.live()) soon = null; if (!moving()) soon ??= run.current(); from = { x: t.clientX, y: t.clientY, id: t.identifier, to: e.target, edge }; ears(from.to, true);
    };
    const go = (e: TouchEvent) => {
      if (!from) return; const t = [...e.touches].find((x) => x.identifier === from!.id); if (!t) return; const dx = t.clientX - from.x; const dy = t.clientY - from.y;
      if (!now) {
        if (!from.edge) { if (Math.abs(dx) > 30 || Math.abs(dy) > 30) done(); return; } if (dx < -SLIP || (Math.abs(dy) > SLIP && Math.abs(dy) >= dx)) return done(); if (dx < SLIP) return; now = soon?.live() ? soon : run.current(); soon = null; if (!now) return done(); now.begin();
        // Whatever else had begun to follow this finger lets go of it.
        mute = true; from.to?.dispatchEvent(Object.assign(new Event('touchcancel', { bubbles: true }), { touches: [], targetTouches: [], changedTouches: [] })); mute = false; from.x = t.clientX; last = [];
      }
      last.push({ x: t.clientX, t: e.timeStamp }); if (last.length > 6) last.shift(); now.put(t.clientX - from.x);
    };
    const end = (e: TouchEvent) => {
      if (mute) return; if (!now) return done(); if ([...e.touches].some((x) => x.identifier === from?.id)) return;
      const n = now; now = null; done(); hush = performance.now() + 350; const a = last[0]; const b = last.at(-1); const v = a && b && b.t > a.t && e.timeStamp - b.t < 80 ? (b.x - a.x) / (b.t - a.t) : 0; const p = n.at() / n.wide;
      n.letGo(e.type === 'touchend' && (v > 0.35 || (p > 0.42 && v > -0.25)), v);
    };
    const click = (e: MouseEvent) => { if (performance.now() < hush) { e.preventDefault(); e.stopPropagation(); } };
    document.addEventListener('touchstart', start, { passive: true, capture: true }); document.addEventListener('click', click, true);
    return () => { done(); leave(); now?.letGo(false, 0); now = null; document.removeEventListener('touchstart', start, true); document.removeEventListener('click', click, true); };
  }, [on]);
}
