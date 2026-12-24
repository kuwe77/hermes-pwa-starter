import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { css, paint, place, skyCss } from '../lib/light.ts';

export type View = 'home' | 'today' | 'deep' | 'idle' | 'door' | 'call';
const still = matchMedia('(prefers-reduced-motion: reduce)'); const night = matchMedia('(prefers-color-scheme: dark)');
const themeNow = (): 'light' | 'dark' => { const t = document.documentElement.dataset.theme; return t === 'dark' || t === 'light' ? t : night.matches ? 'dark' : 'light'; };
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };

/** The glass behind every screen. It is painted once and left alone, except on a call, where the light swells with the sound. */
export function Scene({ view, level, small, note, beat = 0 }: { view: View; note?: boolean; level?: () => number; small?: boolean; beat?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null); const [top, setTop] = useState(0); const [theme, setTheme] = useState(themeNow); const [hour, setHour] = useState(hourNow); const [room, setRoom] = useState({ w: innerWidth, h: Math.max(innerHeight, document.documentElement.clientHeight) });
  // How far down the clock and the notch reach, so the light sits in the clear band on every phone.
  useLayoutEffect(() => setTop(parseFloat(getComputedStyle(canvas.current!.parentElement!).paddingTop) || 0), [room, note]);
  useEffect(() => {
    const look = () => setTheme(themeNow()); const mo = new MutationObserver(look); mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); night.addEventListener('change', look);
    // The keyboard shrinks the window on some phones. The glass stays as it was then.
    const size = () => setRoom((r) => { const w = innerWidth, h = innerHeight; const typing = document.activeElement?.matches('input, textarea'); return w === r.w && (h === r.h || (h < r.h && typing)) ? r : { w, h }; }); addEventListener('resize', size);
    const tick = setInterval(() => setHour(hourNow()), 5 * 6e4); const seen = () => { if (document.visibilityState === 'visible') setHour(hourNow()); }; document.addEventListener('visibilitychange', seen);
    return () => { mo.disconnect(); night.removeEventListener('change', look); removeEventListener('resize', size); clearInterval(tick); document.removeEventListener('visibilitychange', seen); };
  }, []);
  const { w, h } = room; const wide = w >= 900; const call = view === 'call'; const tall = call || view === 'door' || view === 'idle' || wide; const sun = place(hour); const look = call ? 'dark' : theme;
  const low = wide && view === 'today'; const r = call ? Math.min(118, h * 0.145) : low ? 50 : view === 'door' ? 84 : wide ? 128 : 54; const horizon = low ? top + 108 : wide ? 250 : top + (view === 'today' ? 182 : 166); const cx = call || view === 'door' ? w / 2 : wide && view === 'idle' ? (w + 490) / 2 : wide ? w * (0.42 + 0.5 * sun.x) : w * sun.x; const cy = call ? h * 0.35 : view === 'door' ? h * 0.19 : horizon - sun.lift * (wide && !low ? 90 : 54);
  const amp = useRef(0); const spot = useRef({ cy, r }); const lvl = useRef(level); lvl.current = level; const kick = useRef(() => {});
  useEffect(() => {
    const c = canvas.current!; const height = Math.ceil(tall ? h : Math.min(h, h * 0.42)); const scale = call ? Math.min(1, Math.sqrt(4e5 / (w * h))) : Math.min(2, devicePixelRatio || 1); c.width = Math.round(w * scale); c.height = Math.round(height * scale);
    const g = c.getContext('2d', { alpha: false })!; const img = g.createImageData(c.width, c.height); let raf = 0;
    const draw = (y: number, rr: number) => { paint(img.data, { width: c.width / scale, height: c.height / scale, full: h, scale, theme: look, sun: sun.sun, cx, cy: y, r: rr, flute: wide ? 30 : 17 }); g.putImageData(img, 0, 0); };
    if (!call) { draw(cy, r); return; }
    const goal = small ? { cy: h * 0.2, r: r * 0.56 } : { cy, r };
    const step = () => {
      raf = 0; const s = spot.current; const ease = still.matches ? 1 : 0.14; s.cy += (goal.cy - s.cy) * ease; s.r += (goal.r - s.r) * ease; const loud = still.matches ? 0 : Math.min(1, lvl.current?.() ?? 0);
      amp.current += (Math.max(loud, amp.current * 0.9) - amp.current) * 0.4; draw(s.cy, s.r * (1 + amp.current * 0.18));
      if ((lvl.current && !still.matches) || amp.current > 0.01 || Math.abs(goal.cy - s.cy) + Math.abs(goal.r - s.r) > 0.4) raf = requestAnimationFrame(step);
    };
    kick.current = () => { if (!raf) raf = requestAnimationFrame(step); }; draw(spot.current.cy, spot.current.r); kick.current();
    return () => { cancelAnimationFrame(raf); kick.current = () => {}; };
  }, [w, h, tall, call, look, hour, small, cx, cy, r, wide]);
  useEffect(() => { kick.current(); }, [level]);
  useEffect(() => { if (beat && !still.matches) { amp.current = 0.7; kick.current(); } }, [beat]);
  // Many small steps, eased, so the soft light has no edge to see.
  const air = Array.from({ length: 9 }, (_, i) => `${css(sun.sun, (look === 'dark' ? 0.3 : 0.26) * (1 - i / 8) ** 2.2)} ${Math.round((r * 3.4 * i) / 8)}px`).join(', ');
  const light = { '--sky': skyCss(look), '--air': air, '--cx': `${cx}px`, '--cy': `${cy}px` } as CSSProperties;
  return <div className="scene" data-view={view} style={light} aria-hidden="true"><canvas ref={canvas} />{!call && view !== 'door' && <><i className="low" /><i className="frost" /></>}</div>;
}
