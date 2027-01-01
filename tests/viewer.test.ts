import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curve, fitted, flight, heavy, landing, together } from '../src/lib/flight.ts';
import { follow, GAP, inset, PAD, pageAt, places, sheet } from '../src/lib/pdf.ts';

const nums = (s: string) => [...s.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
test('a picture leaves from its small copy and arrives in the middle, never squeezed on the way', () => {
  const small = { x: 60, y: 500, w: 100, h: 100 }; const home = { x: 196, y: 426, w: 390, h: 260 }; const way = flight(small, home, home, [14, 0], curve(0.3, 0.7, 0.12, 1));
  const [x, y, sx, sy] = nums(way.outer[0].transform); assert.deepEqual([x, y, Math.round(sx * 390), Math.round(sy * 260)], [60 - 196, 500 - 426, 100, 100]); assert.deepEqual(nums(way.outer.at(-1)!.transform), [0, 0, 1, 1]);
  way.outer.forEach((o, i) => { const [, , a, b] = nums(o.transform); const [c, d] = nums(way.inner[i].transform); assert.ok(Math.abs(a * c - b * d) < 2e-3, `step ${i} is squeezed`); assert.ok(a * c * 390 >= a * 390 - 0.5 && b * d * 260 >= b * 260 - 0.5, `step ${i} leaves a gap`); });
  assert.deepEqual(nums(way.corners.at(-1)!.borderRadius), [0, 0]);
});
test('a small picture is not blown up, one that may be larger fills the room', () => {
  assert.deepEqual(fitted({ w: 300, h: 200 }, { w: 390, h: 800 }), { w: 300, h: 200 }); assert.deepEqual(fitted({ w: 300, h: 200, more: true }, { w: 390, h: 800 }), { w: 390, h: 260 }); assert.deepEqual(fitted({ w: 1179, h: 2556 }, { w: 393, h: 852 }), { w: 393, h: 852 });
});
test('a flick goes to the next one, a slow pull only past the middle, and nothing goes past the ends', () => {
  assert.equal(landing(0.2, 0.9, -3, 3), 1); assert.equal(landing(-0.2, -0.9, -3, 3), -1); assert.equal(landing(0.4, 0, -3, 3), 0); assert.equal(landing(0.6, 0.1, -3, 3), 1);
  // Thrown back before the finger let go: it stays where it was.
  assert.equal(landing(0.3, -0.8, -3, 3), 0); assert.equal(landing(3.2, 2, -3, 3), 3); assert.equal(heavy(3.5, -3, 3), 3.15); assert.equal(heavy(-3.5, -3, 3), -3.15); assert.equal(heavy(1.2, -3, 3), 1.2);
});
test('older pictures come in before the others, none of them twice', () => {
  const p = (...n: number[]) => n.map((x) => ({ id: String(x) })); const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');
  assert.equal(ids(together(p(1, 2, 3), p(3, 4))), '1234'); assert.equal(ids(together(p(1, 2, 3, 4), p(2))), '1234'); assert.equal(ids(together(p(1, 2), p(5))), '125'); assert.equal(ids(together([], p(5))), '5');
});

const A4 = { w: 595, h: 842 }; const pages = sheet([A4, { w: 842, h: 595 }, A4], 377);
test('pages lie under each other at one width, also one on its side', () => {
  assert.equal(pages.tops[0], PAD); assert.equal(Math.round(pages.heights[0]), 534); assert.equal(Math.round(pages.heights[1]), 266); assert.equal(pages.tops[1], PAD + pages.heights[0] + GAP); assert.equal(pages.h, pages.tops[2] + pages.heights[2] + PAD);
  assert.deepEqual([0, 300, pages.tops[1] + 1, pages.tops[2] + 1, 99999].map((y) => pageAt(pages, y)), [0, 0, 1, 2, 2]);
});
test('what is between two fingers stays there when the page gets larger, up to the edges', () => {
  const box = { w: 393, h: 700 }; const at = { x: 200, y: 350 }; const scroll = { x: 0, y: 400 }; const to = follow(pages, box, 1, scroll, 2.5, at, at); const a = inset(pages, 1, box); const b = inset(pages, 2.5, box);
  assert.ok(Math.abs((at.x + scroll.x - a.x) / 1 - (at.x + to.x - b.x) / 2.5) < 1e-6); assert.ok(Math.abs((at.y + scroll.y - a.y) / 1 - (at.y + to.y - b.y) / 2.5) < 1e-6);
  assert.deepEqual(follow(pages, box, 2.5, to, 1, at, at).x, 0); assert.deepEqual(follow(pages, box, 1, { x: 0, y: 0 }, 1, { x: 0, y: 0 }, { x: 0, y: 500 }), { x: 0, y: 0 }); assert.equal(inset({ w: 377, h: 300 }, 1, box).y, 200);
});
test('words are found whatever their size, and one after another', () => {
  assert.deepEqual(places('susu pekat dan susu cair', 'SUSU'), [[0, 4], [15, 19]]); assert.deepEqual(places('susu  pekat', '  '), []); assert.deepEqual(places('aaaa', 'aa'), [[0, 2], [2, 4]]); assert.deepEqual(places('susu pekat', 'susu   pekat'), [[0, 10]]);
});
