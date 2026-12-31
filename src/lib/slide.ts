/** How one page gives way to another on a phone. Only `translate` and `opacity` move, with a plain curve, so the phone's graphics chip does it while the page is busy drawing. */
const WAY = 'cubic-bezier(0.32, 0.72, 0, 1)'; const IN = 380; const OUT = 320; /** The page below gives way by a little, and dims. */ const GIVE = 26; const DIM = 0.45;
export type Kind = 'in' | 'out' | 'left' | 'right' | 'fade';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** What the page stands on. Null in a design with a picture behind everything: there one page over another would show both, so they only change over. */
function ground(el: HTMLElement | null): string | null { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; if (!/^transparent$|[,/] ?0\)$/.test(s.backgroundColor)) return s.backgroundColor; if (e.classList.contains('app')) break; } return null; }
let stop = () => {};
/** Ends what is moving, at once and in its place. */
export const settle = () => stop();
const LOOKS = ['translate', 'opacity', 'visibility', 'background', 'zIndex', 'boxShadow', 'willChange'] as const;
const bare = (...all: (HTMLElement | null | undefined)[]) => { for (const e of all) if (e) for (const l of LOOKS) e.style[l] = ''; };
/** One page over the other, both to be seen. Without the clip the page counts as wider while something stands at its side, and the phone zooms out to fit it all in. */
function lay(top: HTMLElement, below: HTMLElement | null, over: boolean, color: string) {
  const home = top.parentElement!; home.style.overflow = 'clip'; Object.assign(top.style, { zIndex: over ? '6' : '2', background: color, boxShadow: '0 0 44px rgb(0 0 0 / 0.2)' }); if (below) Object.assign(below.style, { visibility: 'visible', zIndex: '1' });
  return () => { home.style.overflow = ''; bare(top, below); };
}
function run(moves: (Animation | undefined)[], tidy: () => void, end: () => void) {
  let done = false; const all = moves.filter((m) => !!m); const mine = () => { if (done) return; done = true; if (stop === mine) stop = () => {}; clearTimeout(t); tidy(); for (const m of all) m.cancel(); end(); };
  const t = setTimeout(mine, 900); stop = mine; if (!all.length) return mine(); let left = all.length; for (const m of all) m.onfinish = () => { if (!--left) mine(); };
}
/** `over`: the page that moves covers the tabs too. `end` comes exactly once, also when it is cut short. */
export function move(kind: Kind, to: HTMLElement, from: HTMLElement, over: boolean, end: () => void) {
  stop(); if (!to.animate) return end(); const color = ground(to); from.style.visibility = 'visible'; const inner = to.firstElementChild;
  if (color && inner && !still() && kind !== 'in' && kind !== 'out') {
    // The page they leave stays whole behind the new one. Were both half gone, what is behind the pages would shine through, and in a dark frame that is a flash.
    Object.assign(to.style, { background: color, zIndex: '2' }); const side = kind === 'left' ? -16 : kind === 'right' ? 16 : 0; const o = { duration: 200, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' as const };
    return run([to.animate([{ opacity: 0 }, { opacity: 1 }], o), side ? inner.animate([{ translate: `${side}px 0` }, { translate: '0 0' }], { ...o, duration: 260 }) : undefined], () => bare(to, from), end);
  }
  if (still() || !color) {
    const side = still() ? 0 : kind === 'left' ? -16 : kind === 'right' ? 16 : 0; const up = still() || kind !== 'in' ? 0 : 10; const o = { easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' as const };
    return run([to.animate([{ opacity: 0, translate: `${side}px ${up}px` }, { opacity: 1, translate: '0 0' }], { ...o, duration: 220, delay: 30 }), from.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: `${-side * 0.6}px 0` }], { ...o, duration: 110 })], () => bare(from), end);
  }
  const [top, below] = kind === 'in' ? [to, from] : [from, to]; const tidy = lay(top, below, over, color); const o = { duration: kind === 'in' ? IN : OUT, easing: WAY, fill: 'both' as const }; const f = [[{ translate: '100% 0' }, { translate: '0 0' }], [{ translate: '0 0', opacity: 1 }, { translate: `${-GIVE}% 0`, opacity: DIM }]];
  if (kind === 'out') for (const x of f) x.reverse(); run([top.animate(f[0], o), below.animate(f[1], o)], tidy, end);
}
/** The open page under the finger, with the one before it below. */
export function drag(top: HTMLElement, below: HTMLElement | null, over: boolean) {
  stop(); const wide = top.parentElement!.clientWidth; const color = ground(top); const tidy = lay(top, below, over, color ?? ''); if (!color) top.style.boxShadow = 'none'; top.style.willChange = 'translate'; if (below) below.style.willChange = 'translate, opacity'; let x = 0; let let_go = false;
  const looks = (d: number): [Keyframe, Keyframe] => { const p = d / wide; return color ? [{ translate: `${d}px 0` }, { translate: `${-GIVE * (1 - p)}% 0`, opacity: DIM + (1 - DIM) * p }] : [{ translate: `${d * 0.4}px 0`, opacity: 1 - Math.min(1, p * 1.6) }, { translate: '0 0', opacity: Math.max(0, p * 1.8 - 0.8) }]; };
  const put = (d: number) => { x = Math.max(0, Math.min(wide, d)); const [a, b] = looks(x); Object.assign(top.style, a); if (below) Object.assign(below.style, { ...b, opacity: String(b.opacity) }); }; put(0);
  return { put, wide, at: () => x, /** `speed` in pixels a millisecond. */ letGo(away: boolean, speed: number, end: () => void) {
    if (let_go) return; let_go = true; const far = away ? wide - x : x; const ms = still() ? 1 : Math.max(120, Math.min(320, far / Math.max(0.9, Math.abs(speed) * 0.9))); const a = looks(x); const b = looks(away ? wide : 0); const o = { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'both' as const };
    run([top.animate([a[0], b[0]], o), below?.animate([a[1], b[1]], o)], away ? () => { home(); } : tidy, end); const home = () => { top.style.visibility = 'hidden'; if (below) for (const l of ['translate', 'opacity', 'willChange'] as const) below.style[l] = ''; };
  }, /** Once the page below is the open one. */ clear: tidy };
}
/** A page that slept comes back as it was: what it plays once, on opening, is not played again. */
export function asLeft(el: HTMLElement) { for (const m of el.getAnimations?.({ subtree: true }) ?? []) if (m instanceof CSSAnimation && Number.isFinite(m.effect?.getComputedTiming().endTime)) m.finish(); }
/** A call lies over everything. When it closes, what is left of it fades from the page that was under it all along. */
export const rise = (el: HTMLElement) => { el.animate?.([{ opacity: 0, translate: still() ? '0 0' : '0 28px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: WAY }); };
export function sink(el: HTMLElement) { if (!el.animate || el.isConnected) return; el.inert = true; el.setAttribute('aria-hidden', 'true'); document.body.append(el); const m = el.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: still() ? '0 0' : '0 28px' }], { duration: 200, easing: 'ease-in', fill: 'both' }); const end = () => el.remove(); m.onfinish = end; setTimeout(end, 600); }
