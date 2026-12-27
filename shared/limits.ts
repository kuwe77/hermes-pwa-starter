/** How much of each AI plan is used up. */
export interface LimitWindow { label: string; /** 0 to 100. */ used: number; resetsAt: number | null; /** Counts one family of models, so the plan still works when it is full. */ part?: boolean }
export interface Limit { id: string; name: string; windows: LimitWindow[]; /** For accounts paid in advance. */ money: { left: number; currency: string; ok: boolean } | null; at: number }
export interface Limits { items: Limit[]; at: number; /** The last look did not work, so this may be old. */ failed: boolean }
/** How long the numbers count as new. Asking after that starts a new look. */
export const LOOK = 4 * 60_000;
/** From here on a ring turns red. */
export const NEAR = 90;
/** The window closest to its end, which is the one that stops the work. */
export const tight = (l: Limit): LimitWindow | null => { const whole = l.windows.filter((w) => !w.part); return (whole.length ? whole : l.windows).reduce<LimitWindow | null>((a, b) => (a && a.used >= b.used ? a : b), null); };
export const nearEnd = (l: Limit) => { const w = tight(l); return w ? w.used >= NEAR : !!l.money && !l.money.ok; };
