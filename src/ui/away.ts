import { useEffect, useRef, type RefObject } from 'react';
import { busy, ready, still, thrown } from '../lib/slide.ts';

const EDGE = 26; const SLIP = 8; const phone = () => matchMedia('(max-width: 899px)').matches;
/** A file that is not a picture lies over the page as one sheet. From the left edge it goes back like a page; pulled down, by its title or from its first line, it goes down again. `off` closes it the way it came. */
export function useAway(ref: RefObject<HTMLDialogElement | null>, on: boolean, onClose: () => void) {
  const shut = useRef(onClose); shut.current = onClose; const off = useRef(() => shut.current());
  useEffect(() => {
    if (!on) return; const d = ref.current!; let gone = false; let free: (() => void) | null = null; const put = (way: 'x' | 'y', n: number) => { d.style.translate = way === 'x' ? `${n}px 0px` : `0px ${n}px`; };
    const slide = (way: 'x' | 'y', a: number, b: number, o: { duration: number; easing: string }, end: () => void) => { free ??= busy(); const at = (n: number) => ({ translate: way === 'x' ? `${n}px 0px` : `0px ${n}px` }); put(way, b); const m = d.animate([at(a), at(b)], { ...o, fill: 'backwards' }); let done = false; const f = () => { if (done) return; done = true; clearTimeout(t); free?.(); free = null; end(); }; const t = setTimeout(f, o.duration + 250); m.onfinish = f; };
    const leave = (way: 'x' | 'y', a: number, v: number) => { gone = true; d.style.pointerEvents = 'none'; for (const m of d.querySelectorAll<HTMLMediaElement>('audio, video')) m.pause(); const far = way === 'x' ? d.clientWidth : d.clientHeight; slide(way, a, far, a ? thrown(far - a, v) : { duration: 260, easing: 'cubic-bezier(0.4, 0, 0.7, 0.6)' }, () => shut.current()); };
    off.current = () => { if (gone) return; if (still() || !phone()) return shut.current(); leave('y', 0, 0); };
    // It comes up once it has been drawn, or the first pictures of the move would be missing.
    let quit = () => {}; if (!still()) { if (phone()) { const H = d.clientHeight; const m = d.animate([{ translate: `0px ${H}px` }, { translate: '0px 0px' }], { duration: 380, easing: 'cubic-bezier(0.3, 0.35, 0.1, 1)', fill: 'backwards' }); m.pause(); free = busy(); const f = () => { free?.(); free = null; }; m.onfinish = f; quit = ready(d, () => { if (!gone) m.play(); }); setTimeout(f, 1200); } else d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' }); }
    let from: { x: number; y: number; id: number; edge: boolean; top: boolean; head: boolean } | null = null; let way: '' | 'x' | 'y' = ''; let by = 0; let trail: { n: number; t: number }[] = [];
    const down = (e: TouchEvent) => {
      if (gone || way) return; if (e.touches.length !== 1) { from = null; return; } const t = e.touches[0]; const el = e.target as Element; if (el.closest('.toasts, input, .scrub')) return;
      // What is under the finger is already at its start, so pulling it down can only mean the sheet itself.
      let top = !el.closest('audio, video'); for (let s: Element | null = el; s && s !== d; s = s.parentElement) if (s.scrollTop > 0 || s.hasAttribute('data-in')) top = false;
      from = { x: t.clientX, y: t.clientY, id: t.identifier, edge: t.clientX <= EDGE, top, head: !!el.closest('header') }; trail = [];
    };
    const move = (e: TouchEvent) => {
      if (!from || gone) return; const t = [...e.touches].find((x) => x.identifier === from!.id); if (!t) return; const dx = t.clientX - from.x; const dy = t.clientY - from.y;
      if (!way) {
        if (e.touches.length > 1) { from = null; return; } const side = Math.abs(dx) > Math.abs(dy);
        if (from.edge && side && dx > 0) { if (e.cancelable) e.preventDefault(); if (dx < SLIP) return; way = 'x'; }
        else if ((from.top || from.head) && !side && dy > 0) { /* Taken at the first step, or the phone begins to scroll and keeps the finger. */ if (!e.cancelable) { from = null; return; } e.preventDefault(); if (dy < SLIP) return; way = 'y'; }
        else { if (Math.hypot(dx, dy) > 3) from = null; return; }
        from.x = t.clientX; from.y = t.clientY; free ??= busy(); trail = [{ n: 0, t: e.timeStamp }]; return;
      }
      if (e.cancelable) e.preventDefault(); by = Math.max(0, way === 'x' ? dx : dy); trail = [...trail.filter((x) => e.timeStamp - x.t < 90), { n: by, t: e.timeStamp }]; put(way, by);
    };
    const up = (e: TouchEvent) => {
      if (!way) { from = null; return; } if ([...e.touches].some((x) => x.identifier === from?.id)) return; const w = way; const n = by; way = ''; by = 0; from = null; const a = trail[0]; const b = trail.at(-1)!; const v = e.timeStamp - b.t < 80 && b.t > a.t ? (b.n - a.n) / (b.t - a.t) : 0; const far = w === 'x' ? d.clientWidth : d.clientHeight;
      if (e.type === 'touchend' && (v > 0.4 || (n > far * (w === 'x' ? 0.42 : 0.22) && v > -0.25))) leave(w, n, v); else slide(w, n, 0, { duration: still() ? 1 : 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }, () => { d.style.translate = ''; });
    };
    d.addEventListener('touchstart', down, { passive: true }); d.addEventListener('touchmove', move, { passive: false }); d.addEventListener('touchend', up); d.addEventListener('touchcancel', up);
    return () => { quit(); free?.(); d.removeEventListener('touchstart', down); d.removeEventListener('touchmove', move); d.removeEventListener('touchend', up); d.removeEventListener('touchcancel', up); };
  }, [on]);
  return off;
}
