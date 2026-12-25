import { count, DAYS, days as on, EVERY, hour, type Timing } from '../../shared/timing.ts';

const WEEK = [1, 2, 3, 4, 5, 6, 0]; const HOURS = Array.from({ length: 24 }, (_, h) => h);
/** How often, between which hours, on which days. `children` says what else to know about it. */
export function TimingField({ value: t, set, label = 'When should it look?', children }: { value: Timing; set: (t: Timing) => void; label?: string; children?: React.ReactNode }) {
  const once = t.every === 1440; const put = (p: Partial<Timing>) => { const n = { ...t, ...p }; set({ ...n, to: Math.max(n.to, n.from + 1) }); };
  const pick = (label: string, value: number, options: [number, string][], on: (n: number) => void) => <label className="f">{label}<select className="field" value={value} onChange={(e) => on(Number(e.target.value))}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
  return <fieldset className="timing"><legend>{label}</legend>
    {pick('Every', t.every, EVERY, (every) => put({ every }))}
    <div className="span">{pick(once ? 'At' : 'From', t.from, HOURS.map((h) => [h, hour(h)]), (from) => put({ from }))}{!once && pick('Until', t.to, HOURS.slice(t.from).map((h) => [h + 1, hour(h + 1)]), (to) => put({ to }))}</div>
    <div className="days" role="group" aria-label="Days">{WEEK.map((d) => { const on = t.days.includes(d); return <button key={d} type="button" className="day" aria-pressed={on} aria-label={DAYS[d]} disabled={on && t.days.length === 1} onClick={() => put({ days: on ? t.days.filter((x) => x !== d) : [...t.days, d].sort() })}>{DAYS[d].slice(0, 2)}</button>; })}</div>
    <p className="sm muted" role="status">{count(t)}{t.days.length === 6 ? ` N${on(t).slice(1)}.` : t.days.length < 7 ? ` Only on ${on(t)}.` : ''} {children}</p>
  </fieldset>;
}
