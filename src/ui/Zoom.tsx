import { useEffect, useRef, type ReactElement } from 'react';
import { around, deepest, FIT, pinched, rest, spare, stretch, tapped, type Look, type Room } from '../lib/zoom.ts';

type P = { x: number; y: number };
/** What a finger does on a picture that is not zoomed in: to the next one, away, or back. */
export interface Tug {
  /** A finger came down. True when something was on its way, which is held now. */ hold(): boolean;
  /** Where it goes, and where on the screen it began. False when nothing is to follow it. */ begin(way: 'x' | 'y', by: P, at: P, touch: boolean): boolean;
  move(by: P): void; /** `v` in pixels a millisecond. `cut`: the phone took the finger away. */ end(by: P, v: P, cut: boolean): void;
  /** It went nowhere, or stayed on the picture. */ free(): void; tap(): void; /** Two fingers sideways on a trackpad. */ wheel(by: number): void;
}
/** A page that was already blown up goes back to its normal size first, or only a corner of the picture would show. */
function flatten() {
  const m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]'); if (!m || (visualViewport?.scale ?? 1) < 1.01) return;
  const was = m.content; if (was.includes('maximum-scale')) return; m.content = `${was}, maximum-scale=1`; setTimeout(() => { m.content = was; }, 400);
}
/** The phone's own zoom blows up the whole app and tears a full-screen picture apart, so here the fingers move only the picture. One child, drawn at its fitted size. */
export function Zoom({ label, tug, on = true, flat, children }: { label: string; tug?: Tug; /** The one that is open. Another one goes back to its whole size, once it is out of sight. */ on?: boolean; /** Something that is not zoomed, with keys of its own along its lower edge. */ flat?: boolean; children: ReactElement }) {
  const box = useRef<HTMLDivElement>(null); const pulls = useRef(tug); pulls.current = tug; const whole1 = useRef(() => {}); useEffect(() => { if (on) return; const t = setTimeout(() => whole1.current(), 450); return () => clearTimeout(t); }, [on]);
  useEffect(() => {
    flatten();
    const el = box.current!; const pic = el.firstElementChild as HTMLElement; const off = new AbortController(); const on = { signal: off.signal, passive: false } as const;
    /* Safari can put a plain picture on the screen as it is, at its full size, and then a pinch only moves it. Let go of in between, it is drawn again piece by piece, and half of it is missing for a moment. A drawing has no size of its own, so that one is drawn again. */ const framed = pic.classList.contains('pict'); const whole = 'GestureEvent' in window && (framed || pic instanceof HTMLImageElement) && pic.dataset.svg === undefined; if (whole) pic.style.willChange = 'transform';
    let v: Look = FIT; let seen: { room: Room; box: DOMRect } | null = null; /* measured once for every touch: asking in the middle of it makes the page lay itself out again for every step */ let from: Look = FIT; let held: P[] = []; let first: P[] = []; let moved = false; let trail: (P & { t: number })[] = []; let tap: (P & { t: number }) | null = null; let touched = 0; let calm = 0; /* what follows the finger, if it is not the picture itself */ let pulling: P | null = null; let caught = false;
    const room = (): Room => { const w = pic.offsetWidth || 1; const h = pic.offsetHeight || 1; const dots = framed ? Number(pic.dataset.dots) || 0 : pic instanceof HTMLImageElement ? pic.naturalWidth : 0; return { w, h, W: el.clientWidth, H: el.clientHeight, max: deepest(w, dots) }; };
    const show = (n: Look, ms = 0) => { v = n; pic.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none'; pic.style.transform = n.s === 1 && !n.x && !n.y ? '' : `translate(${n.x}px, ${n.y}px) scale(${n.s})`; el.toggleAttribute('data-in', n.s > 1.04); };
    // Kept as one layer only while it moves; afterwards it is drawn again at its new size, so text is sharp.
    const lift = () => { clearTimeout(calm); if (whole) return; pic.style.willChange = 'transform'; }; const settle = (n: Look, ms = 320) => { show(n, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms); clearTimeout(calm); if (!whole) calm = window.setTimeout(() => { pic.style.willChange = ''; }, ms + 60); };
    /** Caught in the middle of a glide, it stops where it is seen. */
    const grab = () => { const m = new DOMMatrixReadOnly(getComputedStyle(pic).transform); lift(); show({ s: m.a, x: m.e, y: m.f }); };
    const spot = (e: { clientX: number; clientY: number }): P => { const r = seen?.box ?? el.getBoundingClientRect(); return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }; };
    const mid = (p: P[]): P => (p.length > 1 ? { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 } : p[0]); const gap = (p: P[]) => Math.max(1, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y));
    const start = (p: P[]) => { if (!held.length) { moved = false; caught = pulls.current?.hold() ?? false; } if (p.length > 1) moved = true; grab(); seen ??= { room: room(), box: el.getBoundingClientRect() }; held = first = p; from = v; trail = []; };
    const keep = (b: P, t: number) => { trail = [...trail.filter((x) => t - x.t < 90), { ...b, t }]; };
    const move = (p: P[], t: number, touch = true) => {
      if (pulling) { keep(p[0], t); pulls.current?.move({ x: p[0].x - pulling.x, y: p[0].y - pulling.y }); return; }
      if (!first.length || p.length !== first.length) return start(p);
      held = p; const a = mid(first); const b = mid(p);
      const by = { x: b.x - a.x, y: b.y - a.y }; if (!moved && Math.hypot(by.x, by.y) < (caught ? 1 : 8)) return; const r = seen?.room ?? room();
      if (!moved && p.length === 1 && pulls.current) {
        // Zoomed in, only its edge can be pushed on, and only sideways.
        const way = caught || Math.abs(by.x) > Math.abs(by.y) ? 'x' : 'y'; const e = spare(r, from.s).x; const out = from.s <= 1.04 || (way === 'x' && Math.abs(by.x) > Math.abs(by.y) * 1.5 && (by.x > 0 ? from.x >= e - 1 : from.x <= 1 - e)); const q = seen!.box;
        if (out && pulls.current.begin(way, by, { x: a.x + q.left + q.width / 2, y: a.y + q.top + q.height / 2 }, touch)) { moved = true; pulling = b; trail = [{ ...b, t }]; return; }
      }
      moved = true; if (flat) return; const s = p.length > 1 ? pinched((from.s * gap(p)) / gap(first), r.max) : from.s;
      if (p.length < 2 && s <= 1.04) return;
      show(stretch(around(from, s, a, b), r)); keep(b, t);
    };
    const end = (t: number, cut = false) => {
      if (pulling) { const o = pulling; const a = trail[0]; const z = trail.at(-1) ?? { ...o, t }; const ms = t - z.t < 80 ? z.t - a.t : 0; pulling = null; held = first = []; seen = null; pulls.current?.end({ x: z.x - o.x, y: z.y - o.y }, ms > 0 ? { x: (z.x - a.x) / ms, y: (z.y - a.y) / ms } : { x: 0, y: 0 }, cut); return; }
      if (held.length) pulls.current?.free(); if (flat) { held = first = []; seen = null; return; }
      const at = held.length ? mid(held) : { x: 0, y: 0 }; const two = held.length > 1; held = first = []; seen = null; const r = room(); const a = trail[0]; const z = trail.at(-1);
      // A flick carries on a little, then stops at the edge.
      const quick = !two && a && z && z.t > a.t && t - z.t < 60 && v.s > 1.04; const go = (d: number) => (Math.abs(d) < 0.1 ? 0 : d * 170);
      settle(rest(quick ? { s: v.s, x: v.x + go((z.x - a.x) / (z.t - a.t)), y: v.y + go((z.y - a.y) / (z.t - a.t)) } : v, r, at), quick ? 520 : 320);
    };
    const fingers = (e: TouchEvent) => [...e.touches].filter((f) => el.contains(f.target as Node)).slice(0, 2).map(spot);
    whole1.current = () => { if (v.s !== 1) show(FIT); }; /* The keys of a video belong to the video. */ const keys = (y: number) => flat && y > el.getBoundingClientRect().bottom - 76 - (el.clientHeight - pic.offsetHeight) / 2;
    el.addEventListener('touchstart', (e) => { touched = e.timeStamp; if (pulling) return; if (!held.length && keys(e.touches[0].clientY)) return; if (e.touches.length > 1) e.preventDefault(); start(fingers(e)); }, on);
    el.addEventListener('touchmove', (e) => { if (!held.length) return; if (e.cancelable) e.preventDefault(); const p = fingers(e); if (p.length) move(p, e.timeStamp); }, on);
    let once = 0; const up = (e: TouchEvent) => {
      touched = e.timeStamp; if (!held.length) return; if (pulling) return end(e.timeStamp, e.type === 'touchcancel'); const p = fingers(e); if (p.length) { start(p); moved = true; return; }
      if (e.type === 'touchend' && !moved && held.length === 1 && !flat) {
        const at = held[0]; clearTimeout(once); if (tap && e.timeStamp - tap.t < 320 && Math.hypot(at.x - tap.x, at.y - tap.y) < 32) { if (e.cancelable) e.preventDefault(); tap = null; held = first = []; seen = null; pulls.current?.free(); settle(tapped(v, room(), at)); return; }
        tap = { ...at, t: e.timeStamp }; if (pulls.current && !caught) once = window.setTimeout(() => pulls.current?.tap(), 330);
      } else tap = null;
      end(e.timeStamp);
    };
    el.addEventListener('touchend', up, on); el.addEventListener('touchcancel', up, on);
    // Mouse, trackpad and keyboard.
    let down = false;
    el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button || flat) return; down = true; el.setPointerCapture(e.pointerId); start([spot(e)]); }, on);
    el.addEventListener('pointermove', (e) => { if (down && e.pointerType === 'mouse') move([spot(e)], e.timeStamp, false); }, on);
    for (const k of ['pointerup', 'pointercancel'] as const) el.addEventListener(k, (e) => { if (down && e.pointerType === 'mouse') { down = false; end(e.timeStamp, k === 'pointercancel'); } }, on);
    el.addEventListener('dblclick', (e) => { if (flat) return; if (e.timeStamp - touched > 800) settle(tapped(v, room(), spot(e))); }, on);
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (!(e.ctrlKey || e.metaKey) && v.s <= 1.04 && pulls.current) return pulls.current.wheel(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0); if (flat) return; const r = room(); const n = e.ctrlKey || e.metaKey ? around(v, Math.min(r.max, Math.max(1, v.s * Math.exp(-e.deltaY * 0.01))), spot(e)) : { s: v.s, x: v.x - e.deltaX, y: v.y - e.deltaY }; show(rest(n, r, spot(e))); }, on);
    // Safari's own pinch: stopped on the phone, used for the Mac's trackpad.
    let g: Look = FIT;
    for (const k of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(k, (x) => { x.preventDefault(); if (flat || held.length || x.timeStamp - touched < 800) return; const e = x as unknown as { scale: number; clientX: number; clientY: number }; if (k === 'gesturestart') g = v; else { const r = room(); show(rest(around(g, Math.min(r.max, Math.max(1, g.s * e.scale)), spot(e)), r)); } }, on);
    el.addEventListener('keydown', (e) => {
      if (flat || e.metaKey || e.ctrlKey || e.altKey) return; const r = room(); const by = { ArrowLeft: [90, 0], ArrowRight: [-90, 0], ArrowUp: [0, 90], ArrowDown: [0, -90] }[e.key];
      const n = e.key === '+' || e.key === '=' ? around(v, Math.min(r.max, v.s * 1.5), { x: 0, y: 0 }) : e.key === '-' ? around(v, v.s / 1.5, { x: 0, y: 0 }) : e.key === '0' ? FIT : by && v.s > 1 ? { s: v.s, x: v.x + by[0], y: v.y + by[1] } : null;
      if (n) { e.preventDefault(); settle(rest(n, r), 200); }
    }, on);
    const turned = new ResizeObserver(() => { seen = null; if (!held.length) show(rest(v, room())); }); turned.observe(el);
    return () => { off.abort(); turned.disconnect(); clearTimeout(calm); clearTimeout(once); };
  }, []);
  return <div ref={box} className="zoom" role="group" aria-label={label} tabIndex={0}>{children}</div>;
}
