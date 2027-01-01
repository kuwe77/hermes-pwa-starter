/** How a picture goes between its small copy on the page and the middle of the screen. The small copy shows a square cut out of it, so on the way the frame and the picture inside it change size each by itself. Only transforms move, worked out beforehand, so the graphics chip does it alone. */
export interface Box { /** Its middle. */ x: number; y: number; w: number; h: number }
export const boxOf = (r: { left: number; top: number; width: number; height: number }): Box => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height });
/** The curve of CSS, as a number. */
export function curve(x1: number, y1: number, x2: number, y2: number) {
  const f = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (p: number) => { if (p <= 0 || p >= 1) return Math.min(1, Math.max(0, p)); let lo = 0; let hi = 1; for (let i = 0; i < 24; i++) { const t = (lo + hi) / 2; if (f(x1, x2, t) < p) lo = t; else hi = t; } return f(y1, y2, (lo + hi) / 2); };
}
const STEPS = 24; const n = (v: number) => Math.round(v * 1e4) / 1e4;
/** `home` is where the frame lies by itself. `round` is how round its corners look on the screen, at the start and at the end. */
export function flight(from: Box, to: Box, home: Box, round: [number, number], ease: (p: number) => number) {
  const outer: { transform: string }[] = []; const inner: { transform: string }[] = []; const corners: { borderRadius: string }[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const p = ease(i / STEPS); const at = (a: number, b: number) => a + (b - a) * p; const sx = Math.max(1e-3, at(from.w, to.w) / home.w); const sy = Math.max(1e-3, at(from.h, to.h) / home.h); const s = Math.max(sx, sy); const r = at(...round);
    outer.push({ transform: `translate(${n(at(from.x, to.x) - home.x)}px, ${n(at(from.y, to.y) - home.y)}px) scale(${n(sx)}, ${n(sy)})` }); inner.push({ transform: `scale(${n(s / sx)}, ${n(s / sy)})` }); corners.push({ borderRadius: `${n(r / sx)}px / ${n(r / sy)}px` });
  }
  return { outer, inner, corners };
}
/** As large as the room allows. One whose full size is not known yet (`more`) is taken to be larger than the room. */
export function fitted(d: { w: number; h: number; more?: boolean }, room: { w: number; h: number }) { const k = Math.min(room.w / d.w, room.h / d.h); const s = d.more ? k : Math.min(1, k); return { w: Math.round(d.w * s), h: Math.round(d.h * s) }; }
/** Which picture it comes to rest on. `at` is where the row is now, counted in pictures, and `v` how fast it goes, in pixels a millisecond towards the next one. */
export const landing = (at: number, v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v > 0.3 ? Math.ceil(at) : v < -0.3 ? Math.floor(at) : Math.round(at)));
/** Past the last one it still follows the finger, but heavier. */
export const heavy = (at: number, lo: number, hi: number) => (at < lo ? lo - (lo - at) * 0.3 : at > hi ? hi + (at - hi) * 0.3 : at);
/** Older ones first, and none of them twice. One that was opened by itself finds its place between the others. */
export function together<T extends { id: string }>(older: T[], now: T[]): T[] { if (now.length === 1 && older.some((x) => x.id === now[0].id)) return older; const had = new Set(now.map((x) => x.id)); return [...older.filter((x) => !had.has(x.id)), ...now]; }
