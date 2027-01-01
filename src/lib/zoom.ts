/** Where a picture is: its size against the fitted one, and how far its middle is from the middle of the screen. */
export type Look = { s: number; x: number; y: number };
export type Room = { w: number; h: number; W: number; H: number; max: number };
export const FIT: Look = { s: 1, x: 0, y: 0 };
const hold = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Far enough to see every dot of a big screenshot, and always enough to be worth it on a small picture. */
export const deepest = (w: number, dots: number) => hold(w ? dots / w : 0, 5, 12);
/** Same spot of the picture stays under the fingers: it was at `from`, the fingers are now at `to`. */
export const around = (v: Look, s: number, from: { x: number; y: number }, to = from): Look => ({ s, x: to.x - ((from.x - v.x) * s) / v.s, y: to.y - ((from.y - v.y) * s) / v.s });
/** How far it can be moved before its edge comes in. */
export const spare = (r: Room, s: number) => ({ x: Math.max(0, (r.w * s - r.W) / 2), y: Math.max(0, (r.h * s - r.H) / 2) });
/** Where it comes to rest: never smaller than fitted, never too deep, never dragged off the screen. */
export function rest(v: Look, r: Room, at = { x: 0, y: 0 }): Look {
  const s = v.s < 1.04 ? 1 : Math.min(v.s, r.max); const t = s === v.s ? v : around(v, s, at); const e = spare(r, s);
  return { s, x: hold(t.x, -e.x, e.x) + 0, y: hold(t.y, -e.y, e.y) + 0 };
}
/** Past an edge it still follows the finger, but heavier. */
export function stretch(v: Look, r: Room): Look {
  const e = spare(r, v.s); const soft = (n: number, m: number) => (Math.abs(n) <= m ? n : Math.sign(n) * (m + (Math.abs(n) - m) * 0.35));
  return { s: v.s, x: soft(v.x, e.x), y: soft(v.y, e.y) };
}
/** The size while two fingers are on it. */
export const pinched = (s: number, max: number) => (s < 1 ? Math.max(0.6, 1 - (1 - s) * 0.5) : s > max ? Math.min(max * 1.3, max + (s - max) * 0.25) : s);
/** Two taps: in on that spot, or back to the whole picture. A long, thin picture goes in until it fills the screen. */
export const tapped = (v: Look, r: Room, at: { x: number; y: number }): Look => (v.s > 1.04 ? FIT : rest(around(v, hold(Math.max(r.W / r.w, r.H / r.h), 2.5, r.max), at), r));
