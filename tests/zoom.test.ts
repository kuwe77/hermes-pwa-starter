import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, deepest, FIT, pinched, rest, stretch, tapped, type Room } from '../src/lib/zoom.ts';

const r: Room = { w: 390, h: 240, W: 390, H: 600, max: 6 };
const under = (v: { s: number; x: number; y: number }, p: { x: number; y: number }) => [(p.x - v.x) / v.s, (p.y - v.y) / v.s].map((n) => Math.round(n * 1000) / 1000);

test('the spot between the fingers stays between them', () => {
  const v = { s: 1.7, x: 40, y: -12 }; const a = { x: 80, y: -30 }; const b = { x: 20, y: 65 };
  assert.deepEqual(under(around(v, 3.2, a, b), b), under(v, a));
});
test('it comes to rest inside the screen, never smaller than fitted', () => {
  assert.deepEqual(rest({ s: 0.7, x: 50, y: 9 }, r), FIT); assert.deepEqual(rest({ s: 1.02, x: 3, y: 0 }, r), FIT);
  assert.deepEqual(rest({ s: 2, x: 9999, y: 50 }, r), { s: 2, x: 195, y: 0 });
  assert.deepEqual(rest({ s: 5, x: -9999, y: -9999 }, r), { s: 5, x: -780, y: -300 }); assert.equal(rest({ s: 9, x: 0, y: 0 }, r).s, 6);
});
test('two taps go in on that spot, and two more go back', () => {
  const at = { x: 90, y: 40 }; const v = tapped(FIT, r, at); assert.equal(v.s, 2.5); assert.equal(under(v, at)[0], 90); assert.deepEqual(tapped(v, r, at), FIT);
  assert.equal(tapped(FIT, { w: 100, h: 600, W: 390, H: 600, max: 6 }, at).s, 3.9);
});
test('a big screenshot can be read dot by dot, and the edges give a little', () => {
  assert.equal(deepest(390, 3120), 8); assert.equal(deepest(390, 200), 5); assert.equal(deepest(390, 99999), 12); assert.equal(deepest(0, 0), 5);
  assert.equal(stretch({ s: 2, x: 295, y: 0 }, r).x, 230); assert.equal(pinched(2, 6), 2); assert.ok(pinched(0.1, 6) >= 0.6); assert.ok(pinched(50, 6) < 7.81);
});
