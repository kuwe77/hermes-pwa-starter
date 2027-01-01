import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { boxOf, curve, fitted, flight, heavy, landing, type Box } from '../lib/flight.ts';
import { busy, calm, ready, still, thrown } from '../lib/slide.ts';
import { around } from '../lib/zoom.ts';
import { Zoom, type Tug } from './Zoom.tsx';

export interface Shown { id: string; name: string; mime: string; kind: string; at?: number }
export interface ReelKeys { /** Once the dialog is on the screen. */ enter(): void; step(by: 1 | -1): void; /** Sends the picture back to where it came from, then closes. */ leave(): void }
export const isPic = (f: Shown) => f.kind === 'image' || f.kind === 'video' || /svg/.test(f.mime);
const GAP = 20; /** The strip along the left edge that goes back, as on every page. */ const EDGE = 26;
const HOME = curve(0.3, 0.7, 0.12, 1); const OPEN = 340; const SHUT = 300;
const raw = (id: string) => `/api/files/${id}/raw`;
type Size = { w: number; h: number }; /** `clear`: what is left between the bars. A phone gives a picture all of it, and a tap takes the bars away. */ type Room = Size & { clear: Size };

/** What was tapped last: the same picture can be on a page twice, and it opens from the one that was touched. */
let tapped: Element | null = null; if (typeof document !== 'undefined') document.addEventListener('click', (e) => { tapped = (e.target as Element).closest?.('button, a, [role="button"]') ?? null; }, true);
/** The small copy of a picture on the page under this, if it can be seen there. */
function small(id: string): HTMLImageElement | null {
  /* drawn without a page, in the tests */ if (typeof CSS === 'undefined') return null;
  const as = `img[data-file="${CSS.escape(id)}"]`; for (const i of [...(tapped?.querySelectorAll<HTMLImageElement>(as) ?? []), ...document.querySelectorAll<HTMLImageElement>(as)]) {
    if (!i.isConnected || i.closest('.viewer, .lay[data-off]') || !i.naturalWidth || i.checkVisibility?.({ visibilityProperty: true }) === false) continue;
    const r = i.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2; const s = i.closest('.scroll')?.getBoundingClientRect(); const top = Math.max(0, s?.top ?? 0); const end = Math.min(innerHeight, s?.bottom ?? innerHeight);
    if (r.width > 8 && x > 0 && x < innerWidth && y > top && y < end) return i;
  }
  return null;
}
const roundOf = (i: HTMLElement) => { for (let e: HTMLElement | null = i, k = 0; e && k < 3; e = e.parentElement, k++) { const r = parseFloat(getComputedStyle(e).borderTopLeftRadius); if (r) return Math.min(r, i.clientWidth / 2); } return 0; };
const wide = (src: string) => Number(/[?&]w=(\d+)/.exec(src)?.[1]) || 0;

function Cell({ f, on, played, at, room, first, tug }: { f: Shown; on: boolean; /** Opened by a tap on it, so it plays at once. */ played: boolean; at: number; room: Room; /** What is on the page already, and can be shown at once. */ first?: HTMLImageElement | null; tug: Tug }) {
  const svg = /svg/.test(f.mime); const film = f.kind === 'video'; const [src, setSrc] = useState(() => first?.currentSrc || (svg ? raw(f.id) : `/api/files/${f.id}/thumb?w=1080`));
  // A small copy narrower than was asked for is as large as the picture itself.
  const sized = (i: HTMLImageElement) => ({ w: i.naturalWidth, h: i.naturalHeight, more: !!wide(i.currentSrc) && i.naturalWidth >= wide(i.currentSrc) }); const [dim, setDim] = useState<{ w: number; h: number; more?: boolean } | null>(() => (first?.naturalWidth ? sized(first) : null));
  const [sharp, setSharp] = useState<'' | 'asked' | 'on'>(''); const full = useRef<HTMLImageElement>(null);
  // The picture itself comes once it is the open one and nothing moves: it can be ten times what the screen can show.
  useEffect(() => { if (svg || film) return; if (!on) { const t = setTimeout(() => setSharp(''), 500); return () => clearTimeout(t); } let gone = false; const t = setTimeout(async () => { await calm(); if (!gone) setSharp((x) => x || 'asked'); }, 260); return () => { gone = true; clearTimeout(t); }; }, [on, svg, film]);
  const space: Size = film ? room.clear : room; const box = dim ? (svg ? fitted({ ...dim, more: true }, { w: Math.min(900, space.w), h: space.h }) : fitted(dim, space)) : { w: space.w, h: space.h };
  // A picture that turns out smaller than its copy promised shrinks to its size instead of jumping there.
  const pict = useRef<HTMLDivElement>(null); const was = useRef(box); useLayoutEffect(() => { const o = was.current; was.current = box; const e = pict.current!; if (on && dim && o.w !== box.w && Math.abs(o.w / box.w - o.h / box.h) < 0.02 && !e.style.transform && !still()) e.animate([{ transform: `scale(${o.w / box.w})` }, { transform: 'scale(1)' }], { duration: 220, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }); }, [box.w, box.h]);
  return <div className="cell" data-id={f.id} style={{ left: `calc(${at} * (100% + ${GAP}px))` }} aria-hidden={!on || undefined}><div className="lift"><Zoom label={film ? 'Video' : 'Picture. Pinch or tap twice to zoom.'} tug={tug} on={on} flat={film}><div ref={pict} className="pict" data-svg={svg || undefined} data-dots={dim && !dim.more ? dim.w : undefined} style={{ width: box.w, height: box.h }}><div className="ink">
    <img src={src} alt={on && sharp !== 'on' ? f.name : ''} draggable={false} data-blank={!dim || undefined} onLoad={(e) => { if (sharp !== 'on') setDim(sized(e.currentTarget)); }} onError={() => { if (!film && src !== raw(f.id)) setSrc(raw(f.id)); }} />
    {sharp && <img ref={full} src={raw(f.id)} alt={sharp === 'on' ? f.name : ''} draggable={false} data-blank={sharp !== 'on' || undefined} onLoad={async (e) => { const i = e.currentTarget; await i.decode?.().catch(() => {}); await calm(); if (i.isConnected && i.naturalWidth) { setDim({ w: i.naturalWidth, h: i.naturalHeight }); setSharp('on'); } }} onError={() => setSharp('')} />}
    {film && on && <video src={raw(f.id)} poster={dim ? src : undefined} controls playsInline autoPlay={played} onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoWidth) setDim({ w: v.videoWidth, h: v.videoHeight, more: true }); }} />}
  </div></div></Zoom></div></div>;
}

/** Pictures next to each other. One finger goes to the next or sends it away, two make it larger. `more`: there may be others before the first one that are not here yet. */
export function Reel({ all, now, more, keys, onTurn, onClose }: { all: Shown[]; now: Shown; more?: boolean; keys: Ref<ReelKeys>; onTurn: (f: Shown) => void; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null); const strip = useRef<HTMLDivElement>(null); const [start] = useState(now); const [first] = useState(() => small(now.id)); const [room, setRoom] = useState<Room | null>(null); const [fine] = useState(() => matchMedia('(hover: hover) and (min-width: 900px)').matches);
  // Places are counted from the picture that was opened, so older ones can come in before it and nothing moves.
  const zero = Math.max(0, all.findIndex((x) => x.id === start.id)); const i = Math.max(0, all.findIndex((x) => x.id === now.id));
  const p = useRef({ all, zero, more, onTurn, onClose, here: 0, gone: false, open: false }); Object.assign(p.current, { all, zero, more, onTurn, onClose });
  const ends = () => [-p.current.zero, p.current.all.length - 1 - p.current.zero] as const; const step = () => (stage.current?.clientWidth || innerWidth) + GAP;
  const measure = useCallback((): Room => { const d = stage.current!.closest('dialog')!; const h = d.clientHeight; let over = 0; for (const e of d.querySelectorAll<HTMLElement>(':scope > :is(header, footer)')) { const r = e.getBoundingClientRect(); const t = d.getBoundingClientRect().top; if (r.height) over = Math.max(over, r.top - t > h / 2 ? h - (r.top - t) : r.bottom - t); } const fr = fine ? parseFloat(getComputedStyle(stage.current!).getPropertyValue('--fr')) || 0 : 0; const clear = { w: d.clientWidth - 2 * fr, h: Math.max(120, h - 2 * over - (fr ? 8 : 0)) }; return { ...(fine ? clear : { w: d.clientWidth, h }), clear }; }, [fine]);

  const go = useMemo(() => {
    const parts = () => { const d = stage.current!.closest('dialog')!; const cell = strip.current!.querySelector<HTMLElement>(`[data-id="${CSS.escape(p.current.all[p.current.here + p.current.zero]?.id ?? '')}"]`); return { d, veil: d.querySelector<HTMLElement>(':scope > .veil'), bars: [...d.querySelectorAll<HTMLElement>(':scope > :is(header, footer, .turn)')], lift: cell?.querySelector<HTMLElement>('.lift') ?? null, pict: cell?.querySelector<HTMLElement>('.pict') ?? null, ink: cell?.querySelector<HTMLElement>('.ink') ?? null }; };
    let run: Animation | null = null; let base = 0; let mode: '' | 'x' | 'drop' | 'back' = ''; let from = { x: 0, y: 0 }; let free: (() => void) | null = null; let hid: HTMLElement | null = null; let pushed = 0; let pushedAt = 0; let said = 0; let loose: Animation[] = [];
    const rest = () => { free?.(); free = null; }; const hush = () => { free ??= busy(); }; const show = () => { if (hid) hid.style.visibility = ''; hid = null; };
    /** What it is set to is where it ends, and it is only shown on its way there. So nothing has to be let go of afterwards. */
    const glide = (all: [HTMLElement | null | undefined, Keyframe, Keyframe][], o: { duration: number; easing: string }, end?: () => void) => {
      let last: Animation | null = null; for (const [e, a, b] of all) if (e) { for (const [k, v] of Object.entries(b)) e.style.setProperty(k, String(v)); last = e.animate([a, b], { ...o, fill: 'backwards' }); if (e !== strip.current) loose.push(last); }
      if (!last) return end?.(); const l = last as Animation; let done = false; const f = () => { if (!done) { done = true; clearTimeout(t); end?.(); } }; const t = setTimeout(f, o.duration + 250); l.onfinish = f; l.oncancel = () => { done = true; clearTimeout(t); }; return l;
    };
    const place = (x: number) => { strip.current!.style.translate = `${x}px 0px`; }; const where = () => parseFloat(getComputedStyle(strip.current!).translate) || 0;
    /** On to that one, from where the row is now. */
    const to = (n: number, o?: { duration: number; easing: string }) => {
      const s = strip.current!; const a = where(); const b = -n * step(); p.current.here = n; hush(); run?.cancel(); run = glide([[s, { translate: `${a}px 0px` }, { translate: `${b}px 0px` }]], o ?? { duration: still() ? 1 : 340, easing: 'cubic-bezier(0.3, 0.35, 0.1, 1)' }, () => { run = null; rest(); }) ?? null;
      // The words around it are drawn anew only after it has begun to move, or the first pictures of the move would be missing.
      const mine = ++said; requestAnimationFrame(() => setTimeout(() => { const f = p.current.all[n + p.current.zero]; if (mine === said && f && !p.current.gone) p.current.onTurn(f); }));
    };
    const shut = () => { rest(); show(); flushSync(() => p.current.onClose()); };
    /** Away with it: back into its small copy, or if that is not in sight, on in the way it was going. */
    const leave = (v = { x: 0, y: 0 }) => {
      if (p.current.gone) return; p.current.gone = true; hush(); const { d, veil, bars, lift, pict, ink } = parts(); d.style.pointerEvents = 'none'; for (const m of d.querySelectorAll('video')) m.pause(); const now = p.current.all[p.current.here + p.current.zero];
      const dim = veil ? Number(getComputedStyle(veil).opacity) : 1; const off = (ms: number) => { glide([[veil, { opacity: dim }, { opacity: 0 }]], { duration: ms, easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)' }); glide(bars.map((b) => [b, { opacity: Number(getComputedStyle(b).opacity) }, { opacity: 0 }] as [HTMLElement, Keyframe, Keyframe]), { duration: Math.min(110, ms), easing: 'linear' }); };
      const t = !now || still() ? null : /* hidden while it was pulled at */ hid?.isConnected && hid.dataset.file === now.id ? hid : small(now.id); if (!pict || !ink || !lift || run) { off(180); return void glide([[strip.current, { opacity: 1 }, { opacity: 0 }]], { duration: still() ? 1 : 180, easing: 'ease-out' }, shut); }
      if (!t) { const y = Math.sign(v.y || (parseFloat(lift.style.translate.split(' ')[1]) || 0)); const cs = getComputedStyle(lift); const [x0, y0] = cs.translate === 'none' ? [0, 0] : cs.translate.split(' ').map((q) => parseFloat(q) || 0); const s0 = cs.scale === 'none' ? 1 : parseFloat(cs.scale) || 1; off(210); return void glide([[lift, { translate: `${x0}px ${y0 ?? 0}px`, scale: s0, opacity: 1 }, { translate: `${x0}px ${(y0 ?? 0) + y * d.clientHeight * 0.45}px`, scale: s0 * (y ? 0.9 : 0.95), opacity: 0 }]], { duration: still() ? 1 : 230, easing: 'cubic-bezier(0.25, 0.6, 0.4, 1)' }, shut); }
      const seen = boxOf(pict.getBoundingClientRect()); if (hid !== t) { show(); hid = t; t.style.visibility = 'hidden'; } lift.style.translate = lift.style.scale = ''; pict.style.transition = 'none'; pict.style.transform = ''; const s = stage.current!.getBoundingClientRect(); const home: Box = { x: s.left + s.width / 2, y: s.top + s.height / 2, w: pict.offsetWidth, h: pict.offsetHeight };
      const way = flight(seen, boxOf(t.getBoundingClientRect()), home, [parseFloat(pict.style.borderRadius) || 0, roundOf(t)], HOME); const o = { duration: SHUT, fill: 'both' as const }; off(SHUT * 0.8); pict.style.borderRadius = ''; pict.animate(way.corners, o); ink.animate(way.inner, o); const m = pict.animate(way.outer, o); let done = false; const end = () => { if (!done) { done = true; clearTimeout(late); shut(); } }; const late = setTimeout(end, SHUT + 250); m.onfinish = end;
    };
    /** It comes out of its small copy. Until it has been drawn that one shows. */
    const enter = () => {
      const { d, veil, bars, pict, ink, lift } = parts(); if (!pict || !ink || !lift) return; const t = first?.isConnected && !still() ? first : null; const s = stage.current!.getBoundingClientRect(); const o = { duration: still() ? 1 : OPEN, fill: 'both' as const }; hush();
      const on: Animation[] = []; const begin = (e: HTMLElement | null, k: Keyframe[], x: KeyframeAnimationOptions) => { if (e) { const m = e.animate(k, x); m.pause(); on.push(m); } }; begin(veil, [{ opacity: 0 }, { opacity: 1 }], { ...o, duration: o.duration * 0.8, easing: 'cubic-bezier(0.3, 0.5, 0.3, 1)' }); for (const b of bars) begin(b, [{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(200, o.duration), delay: still() ? 0 : 120, fill: 'both', easing: 'ease-out' });
      if (t) { const home: Box = { x: s.left + s.width / 2, y: s.top + s.height / 2, w: pict.offsetWidth, h: pict.offsetHeight }; const way = flight(boxOf(t.getBoundingClientRect()), home, home, [roundOf(t), 0], HOME); begin(pict, way.outer, o); begin(ink, way.inner, o); begin(pict, way.corners, o); hid = t; t.style.visibility = 'hidden'; } else begin(lift, [{ opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1 }], { ...o, duration: Math.min(260, o.duration), easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
      let done = false; const end = () => { if (done) return; done = true; clearTimeout(late); for (const m of on) m.cancel(); show(); rest(); p.current.open = true; }; const late = setTimeout(end, 1200); ready(d, () => { if (done || p.current.gone) return; for (const m of on) m.play(); void Promise.all(on.map((m) => m.finished)).then(end, () => {}); });
    };
    const dropped = (by: { x: number; y: number }) => { const { veil, bars, lift } = parts(); if (!lift) return; const H = stage.current!.clientHeight; const far = Math.min(1, Math.abs(by.y) / (H * 0.62)); const s = 1 - far * 0.32; const v = around({ s: 1, x: 0, y: 0 }, s, from, { x: from.x + by.x, y: from.y + by.y }); lift.style.translate = `${v.x}px ${v.y}px`; lift.style.scale = String(s); if (veil) veil.style.opacity = String(1 - Math.min(1, far * 1.25)); for (const b of bars) b.style.opacity = String(Math.max(0, 1 - Math.abs(by.y) / 70)); };
    const tug: Tug = {
      hold() { if (p.current.gone) return false; /* what springs back is there at once */ for (const m of loose.splice(0)) if (m.playState === 'running') m.finish(); if (!run) return false; const x = where(); run.cancel(); run = null; place(x); base = x; return true; },
      free() { if (run || p.current.gone) return; const x = where(); if (Math.abs(x + p.current.here * step()) > 0.5) to(p.current.here); else rest(); },
      begin(way, by, at, touch) {
        if (p.current.gone || !p.current.open) return false; const alone = p.current.all.length < 2 && !p.current.more; const s = stage.current!.getBoundingClientRect(); from = { x: at.x - s.left - s.width / 2, y: at.y - s.top - s.height / 2 };
        mode = way === 'y' ? 'drop' : touch && by.x > 0 && (at.x - s.left <= EDGE || alone) && !run ? 'back' : 'x'; if (mode === 'x') base = where(); hush();
        if (mode === 'drop') { const f = p.current.all[p.current.here + p.current.zero]; const t = small(f.id); show(); if (t && !still()) { hid = t; t.style.visibility = 'hidden'; } } return true;
      },
      move(by) {
        if (mode === 'x') { const [lo, hi] = ends(); place(-heavy(-(base + by.x) / step(), lo, hi) * step()); }
        else if (mode === 'drop') dropped(by); else if (mode === 'back') parts().d.style.translate = `${Math.max(0, by.x)}px 0px`;
      },
      end(by, v, cut) {
        const m = mode; mode = ''; if (m === 'x') { const [lo, hi] = ends(); const at = -where() / step(); const n = cut ? p.current.here : Math.max(p.current.here - 2, Math.min(p.current.here + 2, landing(at, -v.x, lo, hi))); return to(n, thrown(Math.abs(n - at) * step(), Math.abs(v.x), 220, 380)); }
        if (m === 'back') { const { d } = parts(); const x = Math.max(0, by.x); const off = !cut && (v.x > 0.35 || (x > d.clientWidth * 0.42 && v.x > -0.25)); const W = d.clientWidth; if (off) { p.current.gone = true; for (const q of d.querySelectorAll('video')) q.pause(); } glide([[d, { translate: `${x}px 0px` }, { translate: `${off ? W : 0}px 0px` }]], thrown(off ? W - x : x, off ? v.x : -v.x), () => { if (off) shut(); else { d.style.translate = ''; rest(); } }); return; }
        if (m === 'drop') {
          const H = stage.current!.clientHeight; if (!cut && (Math.abs(by.y) > H * 0.15 ? v.y * Math.sign(by.y) > -0.25 : Math.abs(v.y) > 0.4 && Math.sign(v.y) === Math.sign(by.y) && Math.abs(by.y) > 14)) return leave(v);
          const { veil, bars, lift } = parts(); if (!lift) return rest(); const o = { duration: still() ? 1 : 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }; glide([...bars.map((b) => [b, { opacity: b.style.opacity || 1 }, { opacity: 1 }] as [HTMLElement, Keyframe, Keyframe]), [veil, { opacity: veil?.style.opacity || 1 }, { opacity: 1 }], [lift, { translate: lift.style.translate || '0px 0px', scale: lift.style.scale || 1 }, { translate: '0px 0px', scale: 1 }]], o, () => { for (const b of bars) b.style.opacity = ''; show(); rest(); });
        }
      },
      tap() { if (!p.current.gone && !fine) stage.current!.closest('dialog')!.toggleAttribute('data-quiet'); },
      wheel(by) { const t = performance.now(); if (t - pushedAt > 160) pushed = 0; pushedAt = t; if (run || !by) return; pushed += by; if (Math.abs(pushed) > 40) { const s = pushed > 0 ? 1 : -1; pushed = 0; next(s); } },
    };
    const next = (by: 1 | -1) => { const [lo, hi] = ends(); const n = p.current.here + by; if (!p.current.gone && !mode && n >= lo && n <= hi) to(n); };
    return { tug, enter, leave, next, place, idle: () => !run && !mode, tidy: () => { run?.cancel(); rest(); show(); } };
  }, []);
  useImperativeHandle(keys, () => ({ enter: () => { flushSync(() => setRoom(measure())); go.enter(); }, step: (by) => go.next(by), leave: () => go.leave() }), []);
  useEffect(() => go.tidy, []);
  // Turned on its side, or a window made smaller: everything is where it was, at the new size.
  useEffect(() => { const seen = new ResizeObserver(() => { if (!p.current.open || p.current.gone || !stage.current) return; setRoom((r) => { const n = measure(); return r && r.w === n.w && r.h === n.h && r.clear.h === n.clear.h ? r : n; }); if (go.idle()) go.place(-p.current.here * step()); }); seen.observe(stage.current!); return () => seen.disconnect(); }, []);
  useLayoutEffect(() => { if (room && !p.current.open) go.place(-p.current.here * step()); }, [room]);
  const near = all.slice(Math.max(0, i - 2), i + 3); const [lo, hi] = [i > 0, i < all.length - 1];
  return <><div className="stage gal" ref={stage}><div className="strip" ref={strip}>{room && near.map((f) => <Cell key={f.id} f={f} at={all.indexOf(f) - zero} on={f.id === now.id} played={f.id === start.id} room={room} first={f.id === start.id ? first : null} tug={go.tug} />)}</div></div>
    {fine && all.length > 1 && <><button type="button" className="ib turn" data-way="back" aria-label="Previous picture" disabled={!lo} onClick={() => go.next(-1)}><ChevronLeft size={26} /></button><button type="button" className="ib turn" data-way="on" aria-label="Next picture" disabled={!hi} onClick={() => go.next(1)}><ChevronRight size={26} /></button></>}</>;
}
