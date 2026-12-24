/** One light behind reeded glass. Everything is worked out here, so there are no pictures to load. */
export type Rgb = [number, number, number];
type Lch = [number, number, number];

export function rgb([L, C, h]: Lch): Rgb {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const g = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
  return [g(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), g(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), g(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const css = (c: Rgb, a = 1) => `rgb(${c.map((v) => Math.round(v)).join(' ')} / ${a})`;

/** Top of the glass to the bottom: how far down, and the colour there. The top is deep enough in both for the clock and white titles. */
const SKY: Record<'light' | 'dark', [number, Lch][]> = {
  light: [[0, [0.44, 0.09, 249]], [0.16, [0.475, 0.092, 244]], [0.27, [0.69, 0.075, 234]], [0.42, [0.88, 0.032, 226]], [1, [0.925, 0.018, 228]]],
  dark: [[0, [0.215, 0.042, 256]], [0.16, [0.285, 0.055, 248]], [0.3, [0.37, 0.06, 238]], [0.5, [0.285, 0.045, 243]], [1, [0.215, 0.034, 250]]],
};
/** What the light looks like through the day. */
const SUN: [number, Lch][] = [[0, [0.92, 0.022, 235]], [5.5, [0.9, 0.04, 80]], [7, [0.87, 0.1, 66]], [10, [0.94, 0.06, 84]], [13, [0.975, 0.032, 95]], [16.5, [0.92, 0.08, 78]], [18.8, [0.82, 0.125, 52]], [20, [0.86, 0.06, 62]], [21.5, [0.92, 0.022, 235]], [24, [0.92, 0.022, 235]]];

const at = <T extends [number, Lch][]>(stops: T, t: number): Rgb => { const i = stops.findIndex(([k]) => k >= t); if (i <= 0) return rgb(stops[i < 0 ? stops.length - 1 : 0][1]); const [a, ca] = stops[i - 1], [b, cb] = stops[i]; return mix(rgb(ca), rgb(cb), (t - a) / (b - a)); };
export const sky = (theme: 'light' | 'dark', t: number) => at(SKY[theme], t);
export const skyCss = (theme: 'light' | 'dark') => `linear-gradient(180deg, ${SKY[theme].map(([k, c]) => `${css(rgb(c))} ${k * 100}%`).join(', ')})`;

/** Where the light is at an hour of their day, 0 to 24. The sun crosses from 6:30 to 19:30, the moon takes the night. x is across the glass, lift is 0 on the horizon and 1 at its highest. */
export function place(hour: number): { x: number; lift: number; sun: Rgb } {
  const day = hour >= 6.5 && hour < 19.5; const u = day ? (hour - 6.5) / 13 : ((hour + 24 - 19.5) % 24) / 11;
  return { x: 0.16 + 0.68 * u, lift: Math.sin(Math.PI * u), sun: at(SUN, hour) };
}

export interface Glass { width: number; height: number; full: number; scale: number; theme: 'light' | 'dark'; sun: Rgb; cx: number; cy: number; r: number; flute: number }
/** Paints the glass. Each flute is a small lens: it squeezes a wide strip of what is behind it into itself, so the disc comes out in slices. Sizes are CSS pixels; `full` is the height the sky is spread over. */
export function paint(data: Uint8ClampedArray, g: Glass) {
  const W = Math.round(g.width * g.scale), H = Math.round(g.height * g.scale); const { r } = g; const soft = 5; const halo = r * 2.6;
  const dx2 = new Float32Array(W), lens = new Float32Array(W);
  for (let i = 0; i < W; i++) {
    const x = i / g.scale; const k = Math.floor(x / g.flute); const u = (x / g.flute - k) * 2 - 1; const seen = (k + 0.5) * g.flute + Math.sin(u * 1.35) * g.flute * 1.2;
    dx2[i] = (seen - g.cx) ** 2;
    // A bright side, a shaded side and a fine seam: enough to read as glass, not as stripes.
    lens[i] = 1 + 0.045 * -u * (1 - u * u) * 2.6 - 0.1 * Math.max(0, Math.abs(u) - 0.86) / 0.14;
  }
  const N = 1024; const far = r + halo; const shade = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) { const d = (i / N) * far; const disc = Math.min(1, Math.max(0, (r + soft - d) / (soft * 2))); const air = d < r ? 1 : Math.max(0, 1 - (d - r) / halo) ** 2.4; shade[i] = Math.max(disc * (0.8 + 0.2 * (1 - Math.min(1, d / r))), air * (g.theme === 'dark' ? 0.42 : 0.2)); }
  let o = 0;
  for (let j = 0; j < H; j++) {
    const y = j / g.scale; const [R, G, B] = sky(g.theme, Math.min(1, y / g.full)); const dy2 = (y - g.cy) ** 2;
    for (let i = 0; i < W; i++, o += 4) {
      const d = Math.sqrt(dx2[i] + dy2); const a = d >= far ? 0 : shade[(d / far * N) | 0]; const l = lens[i];
      data[o] = (R + (g.sun[0] - R) * a) * l; data[o + 1] = (G + (g.sun[1] - G) * a) * l; data[o + 2] = (B + (g.sun[2] - B) * a) * l; data[o + 3] = 255;
    }
  }
}
