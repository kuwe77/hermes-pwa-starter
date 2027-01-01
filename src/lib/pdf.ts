import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { calm } from './slide.ts';

declare const __PDF__: string;
/** Pages under each other at one width, as they lie at normal size. Everything grows from there by one number, so what two fingers do and what stays afterwards are the same to the pixel. */
export interface Sheet { w: number; h: number; tops: number[]; heights: number[] }
export const GAP = 10; export const PAD = 8; export const DEEPEST = 6;
export function sheet(sizes: { w: number; h: number }[], width: number): Sheet { const tops: number[] = []; const heights: number[] = []; let y = PAD; for (const s of sizes) { const h = (width * s.h) / s.w; tops.push(y); heights.push(h); y += h + GAP; } return { w: width, h: y - GAP + PAD, tops, heights }; }
/** The page that takes the middle of the screen. `y` as at normal size. */
export function pageAt(s: Sheet, y: number): number { let lo = 0; let hi = s.tops.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s.tops[m] - GAP / 2 <= y) lo = m; else hi = m - 1; } return lo; }
const hold = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
type P = { x: number; y: number }; type R = { w: number; h: number };
/** Narrower or shorter than the screen, it stands in the middle. */
export const inset = (s: R, z: number, box: R): P => ({ x: Math.max(0, (box.w - s.w * z) / 2), y: Math.max(0, (box.h - s.h * z) / 2) });
/** How far it has to be scrolled at size `z`, so that the spot which was at `from` at size `was` is at `to`. */
export function follow(s: R, box: R, was: number, scroll: P, z: number, from: P, to: P): P {
  const a = inset(s, was, box); const b = inset(s, z, box); const at = (n: 'x' | 'y', size: number, room: number) => hold(((from[n] + scroll[n] - a[n]) / was) * z + b[n] - to[n], 0, Math.max(0, size * z - room)); return { x: at('x', s.w, box.w), y: at('y', s.h, box.h) };
}
/** Every place a word is found in a page. The page is one long string made of pieces; a hit can run over several of them. */
export function places(text: string, q: string): [number, number][] { const out: [number, number][] = []; const w = q.toLowerCase().replace(/\s+/g, ' ').trim(); if (!w) return out; for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) out.push([i, i + w.length]); return out; }

interface Words { text: string; starts: number[]; lines: number[][]; content: object }
interface Leaf { n: number; el: HTMLElement; size: R; known: boolean; page?: PDFPageProxy; canvas?: HTMLCanvasElement; drawn: number; near?: { el: HTMLCanvasElement; key: string }; words?: Promise<Words>; layer?: { el: HTMLElement; divs: HTMLElement[] }; busy?: boolean; bad?: boolean }
export interface Hit { page: number; from: number; to: number }
export interface Told { /** The open page, counted from 1. */ page(n: number, of: number): void; load(part: number): void; zoomed(z: number): void; secret(again: boolean): Promise<string>; found(now: number, all: number, done: boolean): void }
export interface Book { pages: number; go(n: number): void; zoom(by: number): void; find(q: string): void; next(by: 1 | -1): void }
/** A phone gives a page only so much memory for pictures. Past this many dots a page is drawn less sharp, and the part that is in sight once more on top of it. */
const MOST = 5.5e6; const SIDE = 8;

export async function openBook({ box, leaves, scrub, mark }: { box: HTMLElement; leaves: HTMLElement; scrub: HTMLElement; mark: HTMLElement }, url: string, on: Told, quit: AbortSignal): Promise<Book | null> {
  const [lib, { default: worker }] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]); if (quit.aborted) return null;
  lib.GlobalWorkerOptions.workerSrc = worker;
  // The app may not run compiled code, so the parts that would be compiled come as plain scripts.
  const job = lib.getDocument({ url, cMapUrl: `${__PDF__}cmaps/`, cMapPacked: true, standardFontDataUrl: `${__PDF__}standard_fonts/`, wasmUrl: `${__PDF__}wasm/`, useWasm: false, rangeChunkSize: 262144, enableXfa: false, verbosity: 0 });
  quit.addEventListener('abort', () => void job.destroy().catch(() => {}), { once: true });
  job.onProgress = ({ loaded, total }: { loaded: number; total: number }) => { if (total) on.load(Math.min(1, loaded / total)); }; job.onPassword = (use: (s: string) => void, why: number) => { void on.secret(why === lib.PasswordResponses.INCORRECT_PASSWORD).then(use); };
  const doc: PDFDocumentProxy = await job.promise; const first = await doc.getPage(1); await calm(); if (quit.aborted) return null;

  const view = (p: PDFPageProxy) => { const v = p.getViewport({ scale: 1 }); return { w: v.width, h: v.height }; }; const usual = view(first); const N = doc.numPages; const dpr = Math.min(3, devicePixelRatio || 1);
  const all: Leaf[] = Array.from({ length: N }, (_, i) => { const el = document.createElement('div'); el.className = 'leaf'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', `Page ${i + 1}`); return { n: i + 1, el, size: usual, known: i === 0, drawn: 0, page: i ? undefined : first }; }); leaves.replaceChildren(...all.map((l) => l.el));
  let room: R = { w: box.clientWidth, h: box.clientHeight }; const wide = () => (room.w >= 900 ? Math.min(920, room.w - 2 * SIDE) : room.w - 2 * SIDE); let s = sheet(all.map((l) => l.size), wide()); let z = 1; const out = () => ({ w: s.w, h: s.h });
  const least = () => Math.min(1, (room.h - 2 * PAD) / Math.max(...s.heights.slice(0, 50))); const scroll = (): P => ({ x: box.scrollLeft, y: box.scrollTop });
  const dress = () => { const i = inset(out(), z, room); leaves.style.cssText = `--z:${z};width:${s.w * z}px;height:${s.h * z}px;margin:${i.y}px 0 0 ${i.x}px`; box.toggleAttribute('data-in', z > 1.02); };
  const lay = () => { all.forEach((l, i) => { l.el.style.cssText = `--y:${s.tops[i]};--w:${s.w};--h:${s.heights[i]};--fit:${s.w / l.size.w}`; }); dress(); }; lay();

  // ---- drawing ----
  let begun = () => {}; let quiet = true; let resting: ReturnType<typeof setTimeout> | undefined; let task: { l: Leaf; t: RenderTask } | null = null; let going = false; let over = false; quit.addEventListener('abort', () => { over = true; task?.t.cancel(); clearTimeout(resting); });
  const sight = (): [number, number] => { const y = box.scrollTop - inset(out(), z, room).y; return [pageAt(s, y / z), pageAt(s, (y + room.h) / z)]; }; const sharp = (l: Leaf) => (s.w / l.size.w) * z * dpr; const can = (l: Leaf) => Math.min(sharp(l), Math.sqrt(MOST / (l.size.w * l.size.h)));
  const empty = (c?: HTMLCanvasElement) => { if (c) { c.remove(); c.width = c.height = 0; } };
  const drop = (l: Leaf) => { empty(l.canvas); empty(l.near?.el); l.layer?.el.remove(); l.canvas = l.near = l.layer = undefined; l.drawn = 0; };
  const next = (): Leaf | null => { const [a, b] = sight(); const mid = pageAt(s, (box.scrollTop + room.h / 2) / z); const see = []; for (let i = a; i <= b; i++) see.push(all[i]); see.sort((p, q) => Math.abs(p.n - 1 - mid) - Math.abs(q.n - 1 - mid)); for (const l of see) if (!l.bad && Math.abs(l.drawn / can(l) - 1) > 0.02) return l; if (!quiet) return null; for (const i of [b + 1, a - 1, b + 2]) { const l = all[i]; if (l && !l.bad && !l.drawn) return l; } return null; };
  const page = async (l: Leaf) => { l.page ??= await doc.getPage(l.n); if (!l.known) { l.known = true; const w = view(l.page); if (Math.abs(w.w / w.h - l.size.w / l.size.h) > 1e-3) { l.size = w; again(); } else l.size = w; } return l.page; };
  async function paint(l: Leaf) {
    const p = await page(l); if (over) return; const k = can(l); const v = p.getViewport({ scale: k }); const c = document.createElement('canvas'); c.width = Math.floor(v.width); c.height = Math.floor(v.height); const t = p.render({ canvas: c, viewport: v }); task = { l, t };
    try { await t.promise; } catch (e) { empty(c); if ((e as Error).name !== 'RenderingCancelledException') l.bad = true; return; } finally { task = null; }
    // The old one stays until the new one is whole, so nothing goes white in between.
    if (over) return empty(c); const old = l.canvas; l.canvas = c; l.drawn = k; if (!old) c.className = 'fresh'; l.el.prepend(c); empty(old); begun(); void links(l, p);
  }
  async function pump() { if (going || over) return; going = true; try { for (let l = next(); l && !over; l = next()) { await calm(); await paint(l); } } catch { /* the file went away */ } finally { going = false; } if (quiet && !over) void settle(); }
  /** What is only worth doing once it rests at one spot: the sharp part, and words that can be picked. */
  async function settle() {
    const [a, b] = sight(); for (let i = a; i <= b && quiet && !over; i++) { const l = all[i]; if (l.drawn) { if (sharp(l) > l.drawn * 1.12) await close(l); else if (l.near) { empty(l.near.el); l.near = undefined; } await pick(l); } }
    if (!over) all.forEach((l, i) => { if ((i < a - 3 || i > b + 4) && l.drawn) drop(l); }); glow();
  }
  async function close(l: Leaf) {
    const i = l.n - 1; const o = inset(out(), z, room); const x0 = Math.max(0, box.scrollLeft - o.x); const y0 = Math.max(0, box.scrollTop - o.y - s.tops[i] * z); const w = Math.min(s.w * z - x0, room.w); const h = Math.min(s.heights[i] * z - y0, box.scrollTop - o.y + room.h - s.tops[i] * z, room.h); if (w < 8 || h < 8) return; const key = [z, x0, y0, w, h].map(Math.round).join(); if (l.near?.key === key || !l.page) return;
    const k = sharp(l); const v = l.page.getViewport({ scale: k }); const c = document.createElement('canvas'); c.width = Math.floor(w * dpr); c.height = Math.floor(h * dpr); const t = l.page.render({ canvas: c, viewport: v, transform: [1, 0, 0, 1, -x0 * dpr, -y0 * dpr] }); task = { l, t };
    try { await t.promise; } catch { return empty(c); } finally { task = null; }
    const part = (n: number, of: number) => `${(n / of) * 100}%`; c.className = 'close'; c.style.cssText = `left:${part(x0, s.w * z)};top:${part(y0, s.heights[i] * z)};width:${part(w, s.w * z)};height:${part(h, s.heights[i] * z)}`; const old = l.near?.el; l.near = { el: c, key }; (l.canvas ?? l.el.firstChild)?.after(c); empty(old);
  }
  const words = (l: Leaf) => (l.words ??= (async () => { const c = await (await page(l)).getTextContent(); let text = ''; const starts: number[] = []; const lines: number[][] = []; for (const i of c.items) if ('str' in i) { starts.push(text.length); lines.push(i.transform); text += i.str; if (i.hasEOL) text += ' '; } const low = text.toLowerCase(); return { text: low.length === text.length ? low : text, starts, lines, content: c }; })());
  async function pick(l: Leaf) {
    if (l.layer || l.busy) return; l.busy = true; try { const w = await words(l); if (over || !l.drawn) return; const el = document.createElement('div'); el.className = 'textLayer'; const t = new lib.TextLayer({ textContentSource: w.content as never, container: el, viewport: l.page!.getViewport({ scale: 1 }) }); l.el.append(el); await t.render(); l.layer = { el, divs: t.textDivs as HTMLElement[] }; } catch { /* a page without words */ } finally { l.busy = false; }
  }
  async function links(l: Leaf, p: PDFPageProxy) {
    if (l.el.querySelector(':scope > .plink')) return; const v = p.getViewport({ scale: 1 }); for (const a of await p.getAnnotations().catch(() => [])) {
      if (a.subtype !== 'Link' || !(a.url || a.dest)) continue; const [x1, y1] = v.convertToViewportPoint(a.rect[0], a.rect[1]); const [x2, y2] = v.convertToViewportPoint(a.rect[2], a.rect[3]); const e = document.createElement(a.url ? 'a' : 'button'); e.className = 'plink'; e.style.cssText = `left:${(Math.min(x1, x2) / v.width) * 100}%;top:${(Math.min(y1, y2) / v.height) * 100}%;width:${(Math.abs(x2 - x1) / v.width) * 100}%;height:${(Math.abs(y2 - y1) / v.height) * 100}%`;
      if (e instanceof HTMLAnchorElement) { if (!/^(https?|mailto|tel):/i.test(a.url)) continue; e.href = a.url; e.target = '_blank'; e.rel = 'noopener noreferrer'; e.setAttribute('aria-label', a.url); } else { e.setAttribute('aria-label', 'Go to that page'); e.addEventListener('click', async () => { const d = typeof a.dest === 'string' ? await doc.getDestination(a.dest) : a.dest; const r = d?.[0]; if (r === undefined || r === null) return; go(typeof r === 'number' ? r + 1 : (await doc.getPageIndex(r)) + 1); }); }
      l.el.append(e);
    }
  }

  // ---- the place in the file ----
  let told = 0; const tell = () => { const n = pageAt(s, (box.scrollTop + room.h * 0.45) / z) + 1; if (n !== told) { told = n; on.page(n, N); mark.textContent = `${n}`; } const far = box.scrollHeight - room.h; scrub.style.translate = `0px ${far > 0 ? (box.scrollTop / far) * (room.h - scrub.offsetHeight) : 0}px`; };
  let shown: ReturnType<typeof setTimeout> | undefined; const wake = () => { if (box.scrollHeight < room.h * 2.5) return; scrub.toggleAttribute('data-on', true); clearTimeout(shown); shown = setTimeout(() => { if (!grip) scrub.removeAttribute('data-on'); }, 1100); };
  const stir = () => { quiet = false; clearTimeout(resting); resting = setTimeout(() => { quiet = true; void pump(); }, 160); };
  box.addEventListener('scroll', () => { tell(); wake(); stir(); const [a, b] = sight(); if (task && (task.l.n - 1 < a - 1 || task.l.n - 1 > b + 1)) task.t.cancel(); void pump(); }, { passive: true, signal: quit });
  const go = (n: number, y = 0) => { box.scrollTo({ top: (s.tops[hold(n, 1, N) - 1] - PAD) * z + y }); };
  /** Sizes became known, or the room changed: what is being read stays where it is. */
  let waits = false; function again() { if (waits) return; waits = true; setTimeout(() => { waits = false; if (over) return; if (fingers || !quiet) return again(); const i = pageAt(s, box.scrollTop / z); const part = (box.scrollTop / z - s.tops[i]) / s.heights[i]; const x = box.scrollLeft / Math.max(1, s.w * z); s = sheet(all.map((l) => l.size), wide()); z = hold(z, least(), DEEPEST); lay(); box.scrollTo(x * s.w * z, (s.tops[i] + part * s.heights[i]) * z); tell(); void pump(); }, quiet ? 0 : 220); }
  const seen = new ResizeObserver(() => { const r = { w: box.clientWidth, h: box.clientHeight }; if (!r.w || (r.w === room.w && r.h === room.h)) return; const same = r.w === room.w; room = r; if (same) { dress(); tell(); void pump(); } else again(); }); seen.observe(box); quit.addEventListener('abort', () => { seen.disconnect(); clearTimeout(shown); all.forEach(drop); (globalThis.CSS as { highlights?: Map<string, unknown> })?.highlights?.clear(); });

  // ---- larger and smaller ----
  let fingers: { from: P; gap: number; k: number; t: P; at: P; to: P } | null = null; let glide: Animation | null = null; const spot = (e: { clientX: number; clientY: number }): P => { const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const pose = (t: P, k: number) => `translate(${t.x}px, ${t.y}px) scale(${k})`;
  const take = (from: P, gap = 1) => { glide?.finish(); const i = inset(out(), z, room); const sc = scroll(); fingers = { from, gap, k: 1, t: { x: 0, y: 0 }, at: { x: i.x - sc.x, y: i.y - sc.y }, to: from }; box.style.overflow = 'hidden'; leaves.style.willChange = 'transform'; task?.t.cancel(); };
  const spread = (to: P, k: number) => { const f = fingers!; const lo = least(); const n = z * k; f.k = (n < lo ? lo * Math.max(0.7, 1 - (1 - n / lo) * 0.5) : n > DEEPEST ? DEEPEST * (1 + (n / DEEPEST - 1) * 0.25) : n) / z; f.to = to; f.t = { x: to.x - f.at.x - f.k * (f.from.x - f.at.x), y: to.y - f.at.y - f.k * (f.from.y - f.at.y) }; leaves.style.transform = pose(f.t, f.k); };
  const rest = (n = z * fingers!.k, ms = 240) => {
    const f = fingers!; const z2 = hold(n, least(), DEEPEST); const to = follow(out(), room, z, scroll(), z2, f.from, f.to); const i2 = inset(out(), z2, room); const t = { x: i2.x - to.x - f.at.x, y: i2.y - to.y - f.at.y }; const k = z2 / z;
    const keep = () => { glide = null; fingers = null; z = z2; dress(); box.style.overflow = ''; box.scrollTo(to.x, to.y); on.zoomed(z); tell(); stir(); };
    if (Math.abs(t.x - f.t.x) + Math.abs(t.y - f.t.y) + Math.abs(k - f.k) * 300 < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return keep(); const m = leaves.animate([{ transform: pose(f.t, f.k) }, { transform: pose(t, k) }], { duration: ms, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }); glide = m; m.onfinish = () => { keep(); m.cancel(); };
  };
  const jump = (to: number, at: P) => { take(at); rest(to, 280); };
  const two = (e: TouchEvent) => { const [a, b] = [spot(e.touches[0]), spot(e.touches[1])]; return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }; }; let tap: (P & { t: number }) | null = null; let lone: P | null = null; const live = { passive: false, signal: quit } as const; let last = 0;
  box.addEventListener('touchstart', (e) => { last = e.timeStamp; if (e.touches.length === 2) { if (e.cancelable) e.preventDefault(); lone = tap = null; const f = two(e); take(f.mid, f.gap); } else lone = e.touches.length === 1 ? spot(e.touches[0]) : null; }, live);
  box.addEventListener('touchmove', (e) => { if (fingers && !glide && e.touches.length > 1) { if (e.cancelable) e.preventDefault(); const f = two(e); spread(f.mid, f.gap / fingers.gap); } else if (lone && Math.hypot(spot(e.touches[0]).x - lone.x, spot(e.touches[0]).y - lone.y) > 8) lone = null; }, live);
  const lift = (e: TouchEvent) => { last = e.timeStamp; if (fingers && !glide && e.touches.length < 2) return rest(); if (e.type !== 'touchend' || !lone || e.touches.length || (e.target as Element).closest('.plink')) { tap = null; return; } if (tap && e.timeStamp - tap.t < 320 && Math.hypot(lone.x - tap.x, lone.y - tap.y) < 32) { if (e.cancelable) e.preventDefault(); const at = tap; tap = null; jump(z > 1.2 ? 1 : 2.4, at); } else tap = { ...lone, t: e.timeStamp }; };
  box.addEventListener('touchend', lift, live); box.addEventListener('touchcancel', lift, live);
  // Trackpad and mouse. Chrome tells a pinch as a wheel with Control, Safari as a gesture.
  let idle: ReturnType<typeof setTimeout> | undefined; let k = 1; box.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); if (glide) return; if (!fingers) { k = 1; take(spot(e)); } k *= Math.exp(-hold(e.deltaY, -40, 40) * 0.01); spread(fingers!.from, k); clearTimeout(idle); idle = setTimeout(() => { if (fingers && !glide) rest(); }, 140); }, live);
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) box.addEventListener(g, (x) => { x.preventDefault(); const e = x as unknown as { scale: number; clientX: number; clientY: number; timeStamp: number }; if (e.timeStamp - last < 800 || glide) return; if (g === 'gesturestart') take(spot(e)); else if (fingers) g === 'gestureend' ? rest() : spread(fingers.from, e.scale); }, live);
  box.addEventListener('dblclick', (e) => { if (e.timeStamp - last > 800 && !(e.target as Element).closest('.textLayer span')) jump(z > 1.2 ? 1 : 2, spot(e)); }, { signal: quit });

  // ---- the handle along the edge ----
  let grip: { y: number; top: number } | null = null;
  scrub.addEventListener('pointerdown', (e) => { e.preventDefault(); scrub.setPointerCapture(e.pointerId); grip = { y: e.clientY, top: box.scrollTop }; scrub.toggleAttribute('data-held', true); }, { signal: quit });
  scrub.addEventListener('pointermove', (e) => { if (!grip) return; const far = box.scrollHeight - room.h; box.scrollTop = hold(grip.top + ((e.clientY - grip.y) / Math.max(1, room.h - scrub.offsetHeight)) * far, 0, far); }, { signal: quit });
  for (const u of ['pointerup', 'pointercancel']) scrub.addEventListener(u, () => { grip = null; scrub.removeAttribute('data-held'); wake(); }, { signal: quit });

  // ---- finding words ----
  let hits: Hit[] = []; let at = -1; let ask = 0; type Marks = { set(k: string, v: unknown): void; delete(k: string): void }; const marks = (globalThis.CSS as unknown as { highlights?: Marks })?.highlights; const Mark = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  function glow() {
    if (!marks || !Mark) return; if (!hits.length) { marks.delete('pdf-all'); marks.delete('pdf-one'); return; } const some: Range[] = []; const one: Range[] = [];
    void (async () => { for (const l of all) { if (!l.layer) continue; const w = await words(l); const divs = l.layer?.divs; if (!divs) continue; hits.forEach((h, i) => { if (h.page !== l.n) return; const spotOf = (c: number, end: boolean): [Node, number] | null => { let n = w.starts.findLastIndex((x) => (end ? x < c : x <= c)); while (n >= 0 && !divs[n]?.firstChild) n += end ? -1 : 1; const node = divs[n]?.firstChild; return node ? [node, hold(c - w.starts[n], 0, node.textContent!.length)] : null; }; const a = spotOf(h.from, false); const b = spotOf(h.to, true); if (!a || !b) return; const r = document.createRange(); try { r.setStart(...a); r.setEnd(...b); (i === at ? one : some).push(r); } catch { /* laid out anew meanwhile */ } }); } marks.set('pdf-all', new Mark!(...some)); marks.set('pdf-one', new Mark!(...one)); })();
  }
  async function show() { const h = hits[at]; if (!h) return; const l = all[h.page - 1]; const w = await words(l); const p = await page(l); if (hits[at] !== h) return; const m = w.lines[w.starts.findLastIndex((x) => x <= h.from)]; const [x, y] = p.getViewport({ scale: 1 }).convertToViewportPoint(m?.[4] ?? 0, m?.[5] ?? 0); const f = (s.w / l.size.w) * z; box.scrollTo({ left: Math.max(0, x * f - room.w * 0.3), top: Math.max(0, s.tops[h.page - 1] * z + y * f - room.h * 0.36) }); stir(); glow(); }
  const find = (q: string) => { const mine = ++ask; hits = []; at = -1; glow(); if (!q.trim()) return on.found(0, 0, true); const here = told; void (async () => { for (const l of all) { const w = await words(l).catch(() => null); if (mine !== ask || over) return; if (!w) continue; for (const [from, to] of places(w.text, q)) hits.push({ page: l.n, from, to }); if (at < 0) { const i = hits.findIndex((h) => h.page >= here); if (i >= 0) { at = i; void show(); } } if (hits.length || l.n % 20 === 0) on.found(at + 1, hits.length, false); } if (at < 0 && hits.length) { at = 0; void show(); } on.found(at + 1, hits.length, true); glow(); })(); };

  // The pages come in with the first of them drawn, not white. One that takes long to draw does not hold up the others.
  tell(); await new Promise<void>((done) => { begun = done; void pump().then(done); setTimeout(done, 900); }); if (over) return null; box.toggleAttribute('data-ready', true); tell();
  return { pages: N, go, zoom: (by) => jump(by ? z * by : 1, { x: room.w / 2, y: room.h / 2 }), find, next: (by) => { if (!hits.length) return; at = (at + by + hits.length) % hits.length; on.found(at + 1, hits.length, true); void show(); } };
}
