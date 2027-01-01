/** How one page gives way to another on a phone. Only `translate` and `opacity` move, with a plain curve, so the phone's graphics chip does it while the page is busy drawing.
    A move begins only when the page that comes has been drawn. Its clock runs from the moment it is asked for, so on a page that still takes a tenth of a second to draw, the first picture would already show it most of the way in. */
const WAY = 'cubic-bezier(0.3, 0.35, 0.1, 1)'; const IN = 440; const OUT = 400; /** The page below gives way by a little, and a shade falls on it. Were the page itself to fade, its list would show through its own bar. */ const GIVE = 26; const SHADE = 0.16;
/** From one tab to another: only the new page is to be seen, and nearly all of it at once. Two pages through each other read as a ghost, and one that comes up from nothing as a flicker. */ const SOFT = 0.72; const CHANGE = 220; const EASE = 'cubic-bezier(0.2, 0.6, 0.3, 1)';
export type Kind = 'in' | 'out' | 'left' | 'right' | 'fade';
/** Whether the bar with the tabs belongs to the page they leave, and to the one they come to. */
export interface Tabs { from: boolean; to: boolean }
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** What the page stands on. Null in a design with a picture behind everything: there one page over another would show both, so they only change over. */
export function ground(el: HTMLElement | null): string | null { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; if (!/^transparent$|[,/] ?0\)$/.test(s.backgroundColor)) return s.backgroundColor; if (e.classList.contains('app')) break; } return null; }

let held = 0; let after: (() => void)[] = [];
/** From now until what it gives back is called, something moves. */
export function busy() { held++; let on = true; return () => { if (!on) return; on = false; if (--held) return; const all = after; after = []; for (const f of all) f(); }; }
/** Resolves once nothing moves. What comes in from the Mac waits for this, so a page is never drawn anew halfway across the screen. */
export const calm = () => (held ? new Promise<void>((ok) => { after.push(ok); setTimeout(ok, 1500); }) : undefined);

const idle = () => {}; let stop = idle; export const moving = () => stop !== idle; /** The last page that lay on top, and how far off the screen it was when its move was cut short. */ let cut: { top: HTMLElement; far: number; at: number } | null = null;
/** Ends what is moving, at once and in its place. */
export const settle = () => stop();
const LOOKS = ['translate', 'opacity', 'visibility', 'zIndex', 'pointerEvents'] as const;
const bare = (...all: (HTMLElement | null | undefined)[]) => { for (const e of all) if (e) for (const l of LOOKS) e.style[l] = ''; };
const barOf = (el: HTMLElement) => el.closest('.app')?.querySelector<HTMLElement>(':scope > [data-dock]') ?? null; const shadeOf = (home: HTMLElement) => home.querySelector<HTMLElement>(':scope > .shade');
/** Which lies over which. The bar stands at 5: it goes under a page that covers it together with its own, and otherwise stays above both. */
const layer = (top: HTMLElement, below: HTMLElement | null, shade: HTMLElement | null, covers: boolean) => { top.style.zIndex = covers ? '7' : '2'; if (below) below.style.zIndex = '0'; if (shade) Object.assign(shade.style, { zIndex: covers ? '6' : '1', visibility: 'visible' }); };

/** Goes on when the page has been drawn: at the first picture that came on time. Not for ever, though: a tap has to be answered. */
const MOST = 170; const EMPTY = 220;
export function ready(page: HTMLElement, go: () => void) {
  const t0 = performance.now(); let last = 0; let id = 0;
  const look = (t: number) => { const late = performance.now() - t0; const step = last && t - last; last = t; if ((step && step < 26 && !page.querySelector('.skel')) || late > (page.querySelector('.skel') ? EMPTY : MOST)) return go(); id = requestAnimationFrame(look); };
  id = requestAnimationFrame(look); return () => cancelAnimationFrame(id);
}
/** `end` comes first and draws the page as it stays; only then the last picture of the move is let go of. The other way round there is one picture in between, with both pages in it. */
function run(moves: (Animation | null | undefined)[], tidy: (/** Before it was done. */ short: boolean) => void, end: () => void) {
  let done = false; const all = moves.filter((m) => !!m); const free = busy(); const mine = (whole = false) => { if (done) return; done = true; if (stop === mine) stop = idle; clearTimeout(t); end(); tidy(!whole); for (const m of all) m.cancel(); free(); };
  const t = setTimeout(() => mine(true), 1100); stop = mine; if (!all.length) return mine(true); let left = all.length; for (const m of all) m.onfinish = () => { if (!--left) mine(true); };
}
const NONE = '0 0'; const across = (n: number) => `${n}px 0`; const off = (e: HTMLElement) => parseFloat(getComputedStyle(e).translate) || 0;
/** Where each of the two is, with the upper one so far off the screen: 1 is gone, 0 lies over all of the other. */
const places = (wide: number) => ({ upper: (n: number) => ({ translate: across(n * wide) }), lower: (n: number) => ({ translate: across((-GIVE / 100) * wide * (1 - n)) }) }); const shaded = (n: number) => ({ opacity: SHADE * (1 - n) });
const stand = (e: HTMLElement | null | undefined, k: { translate?: string; opacity?: number }) => { if (e) { e.style.translate = k.translate ?? ''; e.style.opacity = k.opacity === undefined ? '' : String(k.opacity); } };
/** `end` comes exactly once, also when it is cut short. */
export function move(kind: Kind, to: HTMLElement, from: HTMLElement, tabs: Tabs, end: () => void) {
  stop(); if (!to.animate) return end(); const bar = barOf(to); const home = to.parentElement!; const wide = home.clientWidth; const over = !still() && !!ground(to) && (kind === 'in' || kind === 'out');
  const [top, below] = kind === 'in' ? [to, from] : [from, to]; const shade = over ? shadeOf(home) : null; const tidy = () => bare(to, from, bar, shade); /* Turned round halfway: it goes on from there. */ const was = over && cut?.top === top && performance.now() - cut.at < 60 ? cut.far : null; cut = null;
  const { upper, lower } = places(wide);
  // Until it has been drawn they see what they saw. The new page is there already, in its place, or it would not be drawn.
  from.style.visibility = 'visible'; if (bar) bar.style.visibility = tabs.from ? 'visible' : 'hidden'; const mine = over && tabs.from !== tabs.to ? ((kind === 'in') === tabs.from ? 'below' : 'top') : null;
  if (over) { layer(top, below, shade, mine !== 'top' && !(tabs.from && tabs.to)); if (bar && mine) bar.style.visibility = 'visible'; if (was !== null) { stand(top, upper(was)); stand(below, lower(was)); stand(shade, shaded(was)); if (mine) stand(bar, (mine === 'below' ? lower : upper)(was)); } else if (kind === 'in') { to.style.opacity = '0.01'; if (bar && mine === 'top') bar.style.opacity = '0.01'; } } else { to.style.opacity = '0.01'; }
  to.style.pointerEvents = 'none'; let gone = false; const early = () => { if (gone) return; gone = true; quit(); clearTimeout(guard); if (stop === early) stop = idle; end(); tidy(); /* It was never seen, so there is nothing to take away again. */ if (over && kind === 'in') cut = { top: to, far: 1, at: performance.now() }; }; stop = early;
  const start = () => {
    if (gone) return; gone = true; clearTimeout(guard); to.style.opacity = to.style.pointerEvents = '';
    if (!over) {
      from.style.visibility = 'hidden'; if (bar) bar.style.visibility = tabs.to ? 'visible' : 'hidden'; const side = still() ? 0 : kind === 'left' ? -14 : kind === 'right' ? 14 : 0; const up = still() || kind !== 'in' ? 0 : 8;
      return run([to.animate([{ opacity: SOFT, translate: `${side}px ${up}px` }, { opacity: 1, translate: '0px 0px' }], { duration: CHANGE, easing: EASE, fill: 'both' })], tidy, end);
    }
    const a = was ?? (kind === 'in' ? 1 : 0); const b = kind === 'in' ? 0 : 1; const o = { duration: (kind === 'in' ? IN : OUT) * Math.max(0.45, Math.abs(b - a)), easing: WAY, fill: 'both' as const };
    const rides = mine === 'below' ? lower : upper; if (bar && mine) Object.assign(bar.style, { opacity: '', pointerEvents: kind === 'in' ? 'none' : '' });
    run([top.animate([upper(a), upper(b)], o), below.animate([lower(a), lower(b)], o), shade?.animate([shaded(a), shaded(b)], o), mine && bar?.animate([rides(a), rides(b)], o)], (short) => { cut = short ? { top, far: off(top) / wide, at: performance.now() } : null; tidy(); }, end);
  };
  const quit = ready(to, start); const guard = setTimeout(start, 600);
}
/** What is let go of leaves the finger as fast as the finger went, so there is no jerk. `far` in pixels, `speed` in pixels a millisecond. */
export function thrown(far: number, speed: number, least = 180, most = 360) { const v = Math.max(0.55, speed); const ms = still() || !far ? 1 : Math.max(least, Math.min(most, (far / v) * 1.7)); return { duration: ms, easing: `cubic-bezier(0.25, ${Math.min(1, (v * ms * 0.25) / Math.max(1, far)).toFixed(3)}, 0.3, 1)` }; }
/** The open page under the finger, with the one before it below. Put there as soon as the finger touches the edge, so that it has been drawn by the time the finger moves. */
export function drag(top: HTMLElement, below: HTMLElement | null, tabs: Tabs) {
  stop(); const wide = top.parentElement!.clientWidth; const solid = !!ground(top); const bar = barOf(top); const shade = solid ? shadeOf(top.parentElement!) : null; const mine = tabs.from !== tabs.to ? (tabs.to ? 'below' : 'top') : null; let x = 0; let let_go = false; let free: (() => void) | null = null;
  const tidy = () => { bare(top, below, bar, shade); free?.(); free = null; }; layer(top, below, shade, solid && mine !== 'top' && !(tabs.from && tabs.to)); if (below) Object.assign(below.style, { visibility: 'visible', opacity: solid ? '' : '0.01' }); if (bar && mine === 'below') Object.assign(bar.style, { visibility: 'visible', opacity: solid ? '' : '0.01' });
  const { upper, lower } = places(wide); type Look = { translate: string; opacity?: number }; const looks = (d: number): [Look, Look] => { const p = d / wide; return solid ? [upper(p), lower(p)] : [{ translate: across(d * 0.4), opacity: 1 - Math.min(1, p * 1.6) }, { translate: NONE, opacity: Math.max(0, p * 1.8 - 0.8) }]; };
  const all = (d: number) => { const [a, b] = looks(d); return [[top, a], [below, b], [mine && bar, mine === 'top' ? a : b], [shade, { translate: NONE, ...shaded(d / wide) }]] as [HTMLElement | null, Look][]; };
  const put = (d: number) => { free ??= busy(); x = Math.max(0, Math.min(wide, d)); for (const [e, k] of all(x)) stand(e, k); };
  return { put, wide, at: () => x, letGo(away: boolean, speed: number, end: () => void) {
    if (let_go) return; let_go = true; const o = { ...thrown(away ? wide - x : x, away ? speed : -speed), fill: 'both' as const }; const to = all(away ? wide : 0);
    run(all(x).map(([e, k], i) => e?.animate([k, to[i][1]] as Keyframe[], o)), () => { if (!away) tidy(); }, () => { if (away) { top.style.visibility = 'hidden'; stand(below, {}); stand(bar, {}); if (shade) shade.style.visibility = ''; } end(); });
  }, /** Once the page below is the open one. */ clear: tidy };
}
/** A page that slept comes back as it was: what it plays once, on opening, is not played again. */
export function asLeft(el: HTMLElement) { for (const m of el.getAnimations?.({ subtree: true }) ?? []) if (m instanceof CSSAnimation && Number.isFinite(m.effect?.getComputedTiming().endTime)) m.finish(); }
/** A call lies over everything. When it closes, what is left of it fades from the page that was under it all along. */
export const rise = (el: HTMLElement) => { el.animate?.([{ opacity: 0, translate: still() ? '0 0' : '0 28px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: WAY }); };
export function sink(el: HTMLElement) { if (!el.animate || el.isConnected) return; el.inert = true; el.setAttribute('aria-hidden', 'true'); document.body.append(el); const m = el.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: still() ? '0 0' : '0 28px' }], { duration: 200, easing: 'ease-in', fill: 'both' }); const end = () => el.remove(); m.onfinish = end; setTimeout(end, 600); }
