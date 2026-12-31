import './browser.ts';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import fs from 'node:fs';
import { calm, drag, move, moving, settle } from '../src/lib/slide.ts';

/** Just enough of a page to be moved about: its looks, and every animation it was given. */
class El {
  style: Record<string, string> = {}; moves: { frames: any[]; o: any; onfinish: null | (() => void); cancelled: boolean; cancel(): void }[] = []; parentElement: El | null; waits = false; name: string; clientWidth = 400; kids: El[] = []; classList = { contains: (c: string) => this.name === c };
  constructor(name: string, parent: El | null = null) { this.name = name; this.parentElement = parent; parent?.kids.push(this); }
  animate(frames: any[], o: any) { const m = { frames, o, onfinish: null, cancelled: false, cancel() { m.cancelled = true; } } as El['moves'][number]; this.moves.push(m); return m; }
  closest() { return app; } querySelector(s: string) { return s === '.skel' ? (this.waits ? {} : null) : s.includes('data-dock') ? bar : s.includes('.shade') ? shade : null; }
}
const g = globalThis as any; let app: El, main: El, a: El, b: El, bar: El, shade: El; let now = 0; let next: ((t: number) => void)[] = [];
g.getComputedStyle = (e: El) => ({ backgroundImage: 'none', backgroundColor: 'rgb(1, 2, 3)', translate: e.style.translate ?? 'none' }); g.requestAnimationFrame = (f: (t: number) => void) => next.push(f); g.cancelAnimationFrame = () => { next = []; };
/** One picture on the screen, so many milliseconds after the last. */
const frame = (ms = 16) => { now += ms; const all = next; next = []; for (const f of all) f(now); };
const finish = (...all: El[]) => { for (const e of all) for (const m of e.moves) m.onfinish?.(); };
beforeEach(() => { settle(); next = []; now = 0; app = new El('app'); bar = new El('bar', app); main = new El('main', app); shade = new El('shade', main); a = new El('a', main); b = new El('b', main); });
const go = (kind: Parameters<typeof move>[0], tabs: { from: boolean; to: boolean }, end = () => {}) => move(kind, b as any, a as any, tabs, end);

test('a page starts to move only once it has been drawn, and until then they see what they saw', () => {
  go('in', { from: true, to: false }); assert.equal(b.style.opacity, '0.01'); assert.equal(a.style.visibility, 'visible'); assert.equal(bar.style.visibility, 'visible');
  frame(); frame(110); assert.equal(b.moves.length, 0, 'the picture that took long was the one with the new page in it'); frame(); assert.equal(b.moves.length, 1); assert.equal(b.style.opacity, ''); assert.equal(b.moves[0].frames[0].translate, '400px 0', 'from the very edge'); assert.equal(b.moves[0].frames[1].translate, '0px 0');
});
test('it also waits for what is still being fetched, but not for ever', () => {
  b.waits = true; go('in', { from: true, to: false }); const t = performance.now(); frame(); frame(); frame(); assert.equal(b.moves.length, 0); while (performance.now() - t < 235); frame(); assert.equal(b.moves.length, 1);
});
test('the page as it stays is drawn before the last picture of the move is let go of', () => {
  const said: string[] = []; go('in', { from: true, to: false }, () => said.push(`end ${b.moves[0].cancelled} ${a.style.visibility}`)); frame(); frame(); finish(a, b, bar, shade); assert.deepEqual(said, ['end false visible']); assert.ok(b.moves[0].cancelled); for (const e of [a, b, bar, shade]) assert.ok(Object.values(e.style).every((v) => v === ''), e.name); assert.equal(moving(), false);
});
test('the bar goes with the page it stands on, under the page that covers both', () => {
  go('in', { from: true, to: false }); frame(); frame(); assert.deepEqual(bar.moves[0].frames, a.moves[0].frames); assert.ok(Number(b.style.zIndex) > 5); assert.equal(Number(shade.style.zIndex), 6); finish(a, b, bar, shade);
  move('out', a as any, b as any, { from: false, to: true }, () => {}); frame(); frame(); assert.deepEqual(bar.moves[1].frames, a.moves[1].frames); assert.equal(bar.style.visibility, 'visible'); assert.equal(a.moves[1].frames[1].translate, '0px 0');
});
test('between two pages with the bar it does not move, and it comes along with a page that brings it', () => {
  go('in', { from: true, to: true }); frame(); frame(); assert.equal(bar.moves.length, 0); assert.ok(Number(b.style.zIndex) < 5); finish(a, b, shade);
  go('in', { from: false, to: true }); assert.equal(bar.style.opacity, '0.01'); frame(); frame(); assert.deepEqual(bar.moves[0].frames, b.moves[1].frames);
});
test('from tab to tab the old page is gone as soon as the new one is there', () => {
  go('right', { from: true, to: true }); assert.equal(a.style.visibility, 'visible'); frame(); frame(); assert.equal(a.style.visibility, 'hidden'); assert.equal(a.moves.length, 0); assert.ok(b.moves[0].frames[0].opacity > 0.6); assert.equal(b.moves[0].frames[0].translate, '14px 0px');
});
test('they turn back before the page was ever seen: it is not shown to be taken away again', () => {
  go('in', { from: true, to: false }); frame(); settle(); move('out', a as any, b as any, { from: false, to: true }, () => {}); assert.equal(b.style.translate, '400px 0'); frame(); frame(); assert.equal(b.moves[0].frames[0].translate, '400px 0');
});
test('they turn back halfway: it goes on from there', () => {
  go('in', { from: true, to: false }); frame(); frame(); b.style.translate = '120px 0'; settle(); move('out', a as any, b as any, { from: false, to: true }, () => {}); frame(); frame(); assert.equal(b.moves[1].frames[0].translate, '120px 0'); assert.equal(b.moves[1].frames[1].translate, '400px 0');
});
test('let go of, the page leaves the finger as fast as the finger went', () => {
  for (const [at, v] of [[100, 1], [200, 0.8], [60, 2.4]]) { const d = drag(b as any, a as any, { from: false, to: true }); d.put(at); d.letGo(true, v, () => {}); const { duration, easing } = b.moves.at(-1)!.o; const [x1, y1] = easing.match(/[\d.]+/g)!.map(Number); const leaves = (y1 / x1) * ((400 - at) / duration); assert.ok(Math.abs(leaves - v) < 0.05, `${leaves} for ${v}`); d.clear(); settle(); }
});
test('touching the edge puts the page before in its place, and nothing is to be seen of it yet', () => {
  const d = drag(b as any, a as any, { from: false, to: true }); assert.equal(a.style.visibility, 'visible'); assert.equal(b.style.translate ?? '', ''); assert.equal(calm(), undefined, 'nothing moves, so nothing has to wait'); d.put(80); assert.equal(b.style.translate, '80px 0'); assert.equal(bar.style.translate, a.style.translate); assert.ok(calm()); d.clear(); assert.equal(calm(), undefined); assert.equal(bar.style.translate, '');
});
test('what comes in from the Mac waits until the page stands still', async () => {
  go('in', { from: true, to: false }); assert.equal(calm(), undefined, 'while it is being drawn it may still come in'); frame(); frame(); let in1 = false; const w = calm()!.then(() => { in1 = true; }); await Promise.resolve(); assert.equal(in1, false); finish(a, b, bar, shade); await w; assert.ok(in1);
});
test('the bar has no entrance of its own, and every design has marked it', () => {
  const css = ['src/styles.css', 'src/designs/room/room.css', 'src/designs/crew/crew.css'].map((f) => fs.readFileSync(f, 'utf8')).join('\n'); for (const m of css.matchAll(/\[data-bare\] \.(?:tabs|rdock|cdock) \{([^}]*)\}/g)) assert.ok(!/transition|translate|opacity/.test(m[1]), m[0]);
  for (const f of ['src/designs/glass.tsx', 'src/designs/room/index.tsx', 'src/designs/crew/index.tsx']) assert.match(fs.readFileSync(f, 'utf8'), /<nav data-dock="" className="(tabs|rdock|cdock)"/);
});
