// Every time is shown in the time zone of the phone or computer it is read on.
const TZ = undefined;
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, ...o });
const T = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
const D = f({ day: 'numeric', month: 'short' }), DY = f({ day: 'numeric', month: 'short', year: '2-digit' }), W = f({ weekday: 'long' }), K = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }), Y = f({ year: 'numeric' });
export const clock = (t: number) => T.format(t).replace(/\s?([AP])M/, (_m, a) => (a === 'A' ? ' am' : ' pm'));
export const dayKey = (t: number) => K.format(t);
export function day(t: number, now = Date.now()) {
  const k = dayKey(t); if (k === dayKey(now)) return 'Today'; if (k === dayKey(now - 864e5)) return 'Yesterday'; if (k === dayKey(now + 864e5)) return 'Tomorrow';
  if (t < now && now - t < 6 * 864e5) return W.format(t); return Y.format(t) === Y.format(now) ? D.format(t) : DY.format(t);
}
/** An hour of today, or of a day after it, on the clock of this phone or computer. */
export const hourOf = (h: number, plus = 0, now = Date.now()) => { const d = new Date(now); d.setDate(d.getDate() + plus); return d.setHours(h, 0, 0, 0); };
export const when = (t: number) => (dayKey(t) === dayKey(Date.now()) ? clock(t) : day(t));
export const full = (t: number) => { const d = day(t); return `${d}, ${clock(t)}`; };
export function took(ms: number) { const s = Math.max(0, Math.round(ms / 1000)); if (s < 60) return `${s}s`; const m = Math.floor(s / 60); const h = Math.floor(m / 60); return m < 60 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : h < 48 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`; }
export const size = (n: number | null) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
export const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
