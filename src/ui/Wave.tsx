import { useEffect, useRef } from 'react';
import type { TurnState } from '../../shared/types.ts';

const still = matchMedia('(prefers-reduced-motion: reduce)');
/** Fine strokes that fill the outline of the light. Flat while working, up once for every real tool step or with the real sound level; nothing here loops on a timer. Idle draws nothing. */
export function Wave({ state, pulse = 0, level }: { state: TurnState; pulse?: number; level?: () => number }) {
  const svg = useRef<SVGSVGElement>(null); const path = useRef<SVGPathElement>(null); const live = useRef({ w: 44, h: 18, amp: 0, raf: 0, state, level }); const draw = useRef((t: number) => { void t; });
  useEffect(() => {
    const L = live.current; const el = svg.current!;
    draw.current = (t) => {
      L.raf = 0; L.amp *= 0.94; if (L.level) L.amp = Math.max(L.amp, Math.min(1, L.level() * 1.4)); if (L.amp < 0.02 || still.matches) L.amp = 0;
      const n = Math.max(5, Math.floor(L.w / 5)); const gap = L.w / n; const mid = L.h / 2; const tall = mid - 1.5; let d = '';
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) / n) * 2 - 1; const round = Math.sqrt(1 - u * u); const y = L.state === 'waiting' ? round * tall * 0.8 : 0.6 + round * tall * L.amp * (0.5 + 0.5 * Math.abs(Math.sin(i * 1.9 + t / 80)));
        d += `M${((i + 0.5) * gap).toFixed(1)} ${(mid - y).toFixed(1)}V${(mid + y).toFixed(1)}`;
      }
      path.current?.setAttribute('d', d); if (L.amp || L.level) L.raf = requestAnimationFrame(draw.current);
    };
    const ro = new ResizeObserver(([e]) => { L.w = Math.max(20, e.contentRect.width); L.h = Math.max(10, e.contentRect.height); if (!L.raf) L.raf = requestAnimationFrame(draw.current); });
    ro.observe(el); return () => { ro.disconnect(); cancelAnimationFrame(L.raf); L.raf = 0; };
  }, []);
  useEffect(() => { const L = live.current; const was = L.state; L.state = state; L.level = level; if (was === 'idle' && state !== 'idle') L.amp = 0.7; if (!L.raf) L.raf = requestAnimationFrame(draw.current); }, [state, level]);
  useEffect(() => { if (!pulse) return; const L = live.current; L.amp = 1; if (!L.raf) L.raf = requestAnimationFrame(draw.current); }, [pulse]);
  return <svg ref={svg} className="wave" data-s={state} aria-hidden="true"><path ref={path} /></svg>;
}
