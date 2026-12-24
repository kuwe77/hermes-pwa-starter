import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { link } from '../lib/router.ts';
import { clock } from '../lib/time.ts';

export interface DayRun { id: string; cronId: string; name: string; at: number; kind: 'ok' | 'bad' | 'next' }
const DAY = 864e5; const SAG = 30; const TOP = 26; const R = 6;
const SAYS = { ok: 'Sent something', bad: 'Failed', next: 'Still to come' };

/** The day as the path of the light: jobs that ran hang from it, jobs still to come are hollow. Drag along it to read any of them. */
export function DayLine({ runs, start, children, beside }: { runs: DayRun[]; start: number; children?: ReactNode; beside?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const [w, setW] = useState(340); const now = Date.now();
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => { const ro = new ResizeObserver(([e]) => setW(e.contentRect.width)); ro.observe(box.current!); return () => ro.disconnect(); }, []);
  const u = (at: number) => Math.min(1, Math.max(0, (at - start) / DAY)); const y = (k: number) => TOP + SAG / 2 - 2 * SAG * k * (1 - k);
  const ends: number[] = [];
  const beads = runs.map((r) => { const x = 8 + u(r.at) * (w - 16); let lane = ends.findIndex((e) => x - e > R * 2 + 3); if (lane < 0) lane = ends.length < 5 ? ends.length : ends.indexOf(Math.min(...ends)); ends[lane] = x; return { r, x, y: y(u(r.at)) + 14 + lane * (R * 2 + 3) }; });
  const on = beads.find((b) => b.r.id === pick) ?? beads.filter((b) => b.r.kind !== 'next').at(-1) ?? beads[0];
  const h = Math.max(92, ...beads.map((b) => b.y + 24)); const nx = 8 + u(now) * (w - 16);
  const near = (min: number) => { const at = start + min * 6e4; const b = beads.reduce((a, c) => (Math.abs(c.r.at - at) < Math.abs(a.r.at - at) ? c : a)); setPick(b.r.id); };
  const str = `M8 ${TOP + SAG / 2} Q${w / 2} ${TOP - SAG / 2} ${w - 8} ${TOP + SAG / 2}`;
  return <div className="dayfoot"><div className="list daybox"><div className="dayline" ref={box}>
    <svg width={w} height={h} aria-hidden="true">
      <defs><clipPath id="dl-past"><rect x="0" y="0" width={nx} height={h} /></clipPath></defs>
      <path d={str} className="soft" /><path d={str} clipPath="url(#dl-past)" />
      {[6, 12, 18].map((t) => <text key={t} x={8 + (t / 24) * (w - 16)} y={11} textAnchor="middle">{t === 12 ? 'noon' : t < 12 ? '6 am' : '6 pm'}</text>)}
      <line x1={nx} x2={nx} y1={y(u(now)) - 8} y2={y(u(now)) + 8} className="now" />
      {beads.map((b) => <g key={b.r.id} data-k={b.r.kind} data-on={b === on || undefined}><line x1={b.x} x2={b.x} y1={y(u(b.r.at))} y2={b.y} /><circle cx={b.x} cy={b.y} r={b === on ? R + 2.5 : R} /></g>)}
    </svg>
    {on && <input type="range" min={0} max={1439} value={Math.round((on.r.at - start) / 6e4)} onChange={(e) => near(Number(e.target.value))} aria-label="Jobs through the day" aria-valuetext={`${clock(on.r.at)}, ${on.r.name}, ${SAYS[on.r.kind]}`} onKeyDown={(e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (!d) return; e.preventDefault(); setPick(beads[Math.min(beads.length - 1, Math.max(0, beads.indexOf(on) + d))].r.id); }} />}
  </div>
    {on && <a className="dayread" {...link(`/crons/${encodeURIComponent(on.r.cronId)}`)}><span className="mid"><b className="clip">{on.r.name}</b><span className="sm" data-k={on.r.kind} data-num>{clock(on.r.at)}, {SAYS[on.r.kind].toLowerCase()}</span></span><ChevronRight size={18} /></a>}{children}
  </div>{beside}</div>;
}
