/** When a scheduled look runs, as a person says it: how often, between which hours, on which days. Hermes keeps it as a cron line. */
export interface Timing { /** Minutes from one look to the next. A whole day means once a day, at `from`. */ every: number; /** The hour of the first look. */ from: number; /** No look comes after this hour. 24 is midnight. */ to: number; /** 0 is Sunday. */ days: number[] }
export const EVERY: [number, string][] = [[15, '15 minutes'], [30, '30 minutes'], [60, 'hour'], [120, '2 hours'], [180, '3 hours'], [240, '4 hours'], [360, '6 hours'], [720, '12 hours'], [1440, 'day']];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ALL = [0, 1, 2, 3, 4, 5, 6];
const whole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** What came from a form, or null when it is not a timing. */
export function readTiming(v: any): Timing | null {
  if (!v || !EVERY.some(([m]) => m === v.every) || !whole(v.from, 0, 23) || !whole(v.to, 1, 24) || !Array.isArray(v.days)) return null;
  const days = ALL.filter((d) => v.days.includes(d)); if (!days.length || (v.every < 1440 && v.to <= v.from)) return null;
  return { every: v.every, from: v.from, to: v.every === 1440 ? Math.max(v.to, v.from + 1) : v.to, days };
}
/** The minutes of the day at which it looks. */
export function looks(t: Timing): number[] {
  if (t.every >= 1440) return [t.from * 60];
  const out: number[] = []; for (let m = t.from * 60; m < 1440 && (t.every < 60 ? m < t.to * 60 : m <= t.to * 60); m += t.every) out.push(m); return out;
}
export function toCron(t: Timing): string {
  const at = looks(t); const uniq = (l: number[]) => [...new Set(l)].join(',');
  return `${uniq(at.map((m) => m % 60))} ${uniq(at.map((m) => Math.floor(m / 60)))} * * ${t.days.length === 7 ? '*' : t.days.join(',')}`;
}
/** One field of a cron line as its numbers. Null: written in a way this does not know. */
function field(s: string, min: number, max: number): number[] | null {
  const out = new Set<number>();
  for (const part of s.split(',')) {
    const m = /^(?:(\*)|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/.exec(part); if (!m) return null;
    const step = m[4] ? Number(m[4]) : 1; const a = m[1] ? min : Number(m[2]); const b = m[1] || (m[4] && !m[3]) ? max : Number(m[3] ?? m[2]); if (!step || a < min || b > max || a > b) return null;
    for (let i = a; i <= b; i += step) out.add(i);
  }
  return [...out].sort((a, b) => a - b);
}
/** The timing behind a cron line, or null when someone wrote one that these few choices cannot say. */
export function fromCron(line: unknown): Timing | null {
  const f = String(line ?? '').trim().split(/\s+/); if (f.length !== 5 || f[2] !== '*' || f[3] !== '*') return null;
  const mins = field(f[0], 0, 59); const hours = field(f[1], 0, 23); const dow = field(f[4], 0, 7); if (!mins || !hours || !dow) return null;
  const days = [...new Set(dow.map((d) => d % 7))].sort(); const from = hours[0]; const last = hours.at(-1)!; const at = hours.flatMap((h) => mins.map((m) => h * 60 + m)); const every = at.length === 1 ? 1440 : at[1] - at[0];
  const to = every === 1440 ? from + 1 : every < 60 || (from === 0 && last * 60 + every >= 1440) ? (every < 60 ? last + 1 : 24) : last;
  const t = readTiming({ every, from, to, days }); return t && looks(t).join() === at.join() ? t : null;
}

export const hour = (h: number) => (h % 24 === 0 ? (h ? 'midnight' : '12 am') : h === 12 ? '12 noon' : `${h % 12} ${h < 12 ? 'am' : 'pm'}`);
export const minute = (m: number) => (m % 60 ? `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'am' : 'pm'}` : hour(m / 60));
/** The days it looks on, for when that is not every day. */
export const days = (t: Timing) => { const d = t.days.join(); return d === '1,2,3,4,5' ? 'Monday to Friday' : d === '0,6' ? 'weekends' : t.days.length === 6 ? `not on ${DAYS[ALL.find((x) => !t.days.includes(x))!]}` : t.days.map((x) => DAYS[x].slice(0, 3)).join(', '); };
/** "Every 3 hours, 8 am to 9 pm, Monday to Friday" */
export function says(t: Timing): string {
  const span = t.every === 1440 ? `at ${hour(t.from)}` : t.from === 0 && t.to === 24 ? 'day and night' : `${hour(t.from)} to ${hour(t.to)}`;
  return [`Every ${EVERY.find(([m]) => m === t.every)![1]}`, span, t.days.length < 7 && days(t)].filter(Boolean).join(', ');
}
/** How many looks that is, and when, so nobody has to work it out. */
export function count(t: Timing): string {
  const at = looks(t); const n = at.length; if (n === 1) return `One look, at ${minute(at[0])}.`;
  return `${n} looks a day: ${n <= 6 ? `${at.slice(0, -1).map(minute).join(', ')} and ${minute(at[n - 1])}` : `the first at ${minute(at[0])}, the last at ${minute(at[n - 1])}`}.`;
}
