import { useEffect, useRef, useState } from 'react';
import { compact } from '../lib/time.ts';
export interface ChartSpec { type: 'bar' | 'line' | 'donut'; title?: string; unit?: string; labels: string[]; series: { name: string; values: number[] }[] }
const INK = ['var(--accent)', 'var(--ask)', 'var(--good)', 'var(--bad)', 'var(--muted)'];
export function parseChart(src: string): ChartSpec | null {
  try { const j = JSON.parse(src); if (!['bar', 'line', 'donut'].includes(j.type) || !Array.isArray(j.labels) || !Array.isArray(j.series) || !j.series.length) return null; const labels = j.labels.map(String).slice(0, 60); const series = j.series.slice(0, 5).map((s: any) => ({ name: String(s.name ?? ''), values: labels.map((_: string, i: number) => Number(s.values?.[i]) || 0) })); return { type: j.type, title: j.title && String(j.title), unit: j.unit && String(j.unit), labels, series }; } catch { return null; }
}
const say = (n: number, u?: string) => { const v = Math.abs(n) >= 10_000 ? compact(n) : n.toLocaleString('en', { maximumFractionDigits: 2 }); return !u ? v : /^(RM|\$|€|£|USD|MYR)/i.test(u) ? `${u}${u.length > 1 ? ' ' : ''}${v}` : `${v}${u === '%' ? '' : ' '}${u}`; };
export function Chart({ spec, height = 190 }: { spec: ChartSpec; height?: number }) {
  const [at, setAt] = useState<number | null>(null); const box = useRef<SVGSVGElement>(null); const [W, setW] = useState(340);
  // Drawn at the size it is shown, so labels stay readable on a phone and do not balloon on the computer.
  useEffect(() => { if (!box.current) return; const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width)))); ro.observe(box.current); return () => ro.disconnect(); }, []); const { labels, series, unit } = spec;
  const all = series.flatMap((s) => s.values); const max = Math.max(...all, 0) || 1; const min = Math.min(...all, 0);
  const legend = series.length > 1 && <div className="legend">{series.map((s, i) => <span key={i}><i style={{ background: INK[i] }} />{s.name}</span>)}</div>;
  const head = <>{spec.title && <h4>{spec.title}</h4>}</>;
  if (spec.type === 'donut') {
    const v = series[0].values.map((x) => Math.max(0, x)); const sum = v.reduce((a, b) => a + b, 0) || 1; let a = 0; const C = 2 * Math.PI * 42;
    return <figure className="dia">{head}<div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}><svg viewBox="0 0 110 110" width={150} role="img" aria-label={spec.title ?? 'Chart'} style={{ margin: 0, flex: 'none' }}><g transform="rotate(-90 55 55)">{v.map((x, i) => { const f = x / sum; const el = <circle key={i} cx="55" cy="55" r="42" fill="none" stroke={INK[i % 5]} strokeOpacity={i > 4 ? 0.5 : 1} strokeWidth="17" strokeDasharray={`${Math.max(0, f * C - 1.5)} ${C}`} strokeDashoffset={-a * C} />; a += f; return el; })}</g><text x="55" y="60" textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--ink)">{say(sum, unit)}</text></svg><ul className="sm" style={{ flex: 1, minWidth: 160, padding: 0, listStyle: 'none' }}>{labels.map((l, i) => <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '3px 0', margin: 0 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: INK[i % 5], flex: 'none' }} /><span style={{ flex: 1 }}>{l}</span><b data-num>{say(v[i], unit)}</b></li>)}</ul></div></figure>;
  }
  const H = height, bot = 22, top = 10; const span = max - min || 1; const y = (v: number) => top + (1 - (v - min) / span) * (H - bot - top); const step = W / labels.length; const every = Math.ceil(labels.length / Math.max(4, Math.floor(W / 58)));
  return <figure className="dia">{head}<div className="sm" style={{ minHeight: 24, fontWeight: 600 }} data-num>{at != null ? <>{labels[at]}: {series.map((s) => say(s.values[at], unit)).join(' / ')}</> : <span className="muted">Highest {say(max, unit)}</span>}</div>
    <svg ref={box} height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${spec.title ?? 'Chart'}. ${labels.map((l, i) => `${l} ${series.map((s) => say(s.values[i], unit)).join(', ')}`).slice(0, 30).join('; ')}`} style={{ width: '100%', touchAction: 'pan-y' }} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(labels.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * labels.length)))); }} onPointerLeave={() => setAt(null)}>
      {[0, 0.5, 1].map((f) => <line key={f} x1="0" x2={W} y1={y(min + span * f)} y2={y(min + span * f)} stroke="var(--rule)" strokeWidth="1" />)}
      {at != null && <rect x={at * step} width={step} y={top} height={H - bot - top} fill="var(--accent-soft)" opacity="0.6" />}
      {spec.type === 'bar' ? series.map((s, k) => s.values.map((v, i) => { const bw = Math.min(30, (step * 0.72) / series.length); const x = i * step + step / 2 - (bw * series.length) / 2 + k * bw; const a = y(Math.max(v, 0)), b = y(Math.min(v, 0)); return <rect key={`${k}-${i}`} x={x + 0.5} width={Math.max(1, bw - 1)} y={a} height={Math.max(v ? 1.5 : 0, b - a)} rx={Math.min(4, bw / 3)} fill={INK[k]} />; }))
        : series.map((s, k) => <polyline key={k} fill="none" stroke={INK[k]} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" points={s.values.map((v, i) => `${i * step + step / 2},${y(v)}`).join(' ')} />)}
      {labels.map((l, i) => (i % every === 0 ? <text key={i} x={i === 0 && labels.length > 12 ? 0 : i * step + step / 2} y={H - 5} textAnchor={i === 0 && labels.length > 12 ? 'start' : 'middle'} fontSize="12.5" fill="var(--muted)">{l.length > 9 ? l.slice(0, 8) + '…' : l}</text> : null))}
    </svg>{legend}</figure>;
}
