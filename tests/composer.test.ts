import { g } from './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { addWords, draft, edit, fit, putBack } = await import('../src/lib/draft.ts');
const { fromAlert, roomLeft, screenRoom } = await import('../src/lib/router.ts');

test('words and files that did not go come back ahead of anything typed since', () => {
  const photo = { id: 'a', name: 'a.png' }; edit('t:1', { text: 'send this later', atts: [photo] });
  const was = draft('t:1'); edit('t:1', { text: '', atts: [], voiced: false }); assert.equal(g.localStorage.getItem('draft:t:1'), null);
  edit('t:1', { text: 'next thought' }); putBack('t:1', was);
  assert.equal(draft('t:1').text, 'send this later\nnext thought'); assert.deepEqual(draft('t:1').atts, [photo]); assert.equal(g.localStorage.getItem('draft:t:1'), 'send this later\nnext thought');
});

test('a voice note finished after they left lands in its own topic', () => {
  edit('t:9', { text: 'one' }); addWords('t:9', 'two', true); addWords('t:9', 'three', true); assert.equal(draft('t:9').text, 'one two three'); edit('t:9', { text: 'a line\n' }); addWords('t:9', 'next', true); assert.equal(draft('t:9').text, 'a line\nnext'); edit('t:9', { text: '' });
  edit('t:2', { text: 'half a line' }); addWords('t:2', 'spoken words', true);
  assert.equal(g.localStorage.getItem('draft:t:2'), 'half a line spoken words'); assert.equal(draft('t:2').voiced, true); assert.equal(draft('t:3').text, '');
});

test('ten files in all, and the rest are counted', () => {
  const n = (x: number) => Array.from({ length: x }, (_, i) => i);
  assert.deepEqual(fit(0, n(14)), { take: n(10), left: 4 }); assert.deepEqual(fit(6, n(6)), { take: n(4), left: 2 }); assert.deepEqual(fit(3, n(2)), { take: n(2), left: 0 });
});

test('an alert tapped during a call does not hang up', () => {
  assert.deepEqual(fromAlert('/t/t%3A9?card=q%3A1', ''), { go: '/t/t%3A9?card=q%3A1' });
  assert.deepEqual(fromAlert('/t/t%3A9?card=q%3A1', 't:9'), { stay: '/call/t%3A9?card=q%3A1' });
  assert.deepEqual(fromAlert('/t/t%3A9', 't:9'), { stay: '/call/t%3A9' });
  assert.deepEqual(fromAlert('/t/t%3A8?card=x', 't:9'), { ask: '/t/t%3A8?card=x' }); assert.deepEqual(fromAlert('/inbox', 't:9'), { ask: '/inbox' });
});

test('the keyboard lifts the page, pinching to zoom does not', () => {
  assert.deepEqual(roomLeft({ height: 844, offsetTop: 0, scale: 1 }, 844), { vh: 844, kb: 0, typing: false });
  assert.deepEqual(roomLeft({ height: 508, offsetTop: 0, scale: 1 }, 844), { vh: 508, kb: 336, typing: true });
  assert.deepEqual(roomLeft({ height: 508, offsetTop: 100, scale: 1 }, 844), { vh: 508, kb: 236, typing: true });
  assert.equal(roomLeft({ height: 422, offsetTop: 0, scale: 2 }, 844), null);
  // Leaving a chat with the keyboard up: the next page does not wait for it to slide away.
  assert.deepEqual(roomLeft({ height: 508, offsetTop: 100, scale: 1 }, 844, 844, false), { vh: 844, kb: 0, typing: false }); assert.equal(roomLeft({ height: 422, offsetTop: 0, scale: 2 }, 844, 844, false), null);
  // iOS measured the page 59 short of the screen: fill it, but never while they type.
  assert.equal(roomLeft({ height: 793, offsetTop: 0, scale: 1 }, 793, 852)!.vh, 852);
  assert.deepEqual(roomLeft({ height: 457, offsetTop: 0, scale: 1 }, 793, 852), { vh: 457, kb: 336, typing: true });
});

test('the real screen height is trusted only for the Home Screen app on a phone', () => {
  const at = (o = {}) => screenRoom({ iosApp: true, width: 393, height: 793, screenW: 393, screenH: 852, ...o });
  assert.equal(at(), 852); assert.equal(at({ height: 852 }), 852);
  assert.equal(at({ iosApp: false }), 793); assert.equal(at({ height: 600 }), 600, 'a big gap is something else');
  assert.equal(at({ width: 320 }), 793, 'an iPad window beside another app'); assert.equal(at({ width: 852, height: 393 }), 393, 'on its side');
});

test('a tap counts when the finger lifts, a swipe does not, and no click is left to land on what opened', async () => {
  const { press } = await import('../src/ui/kit.tsx'); let ran = 0; let stopped = 0; const p = press(() => { ran++; });
  const lift = (x: number, y: number, more = {}) => p.onTouchEnd({ changedTouches: [{ clientX: x, clientY: y }], touches: [], cancelable: true, currentTarget: { getBoundingClientRect: () => ({ left: 15, right: 63, top: 780, bottom: 828 }) }, preventDefault: () => { stopped++; }, ...more } as never);
  lift(39, 800); lift(5, 838); assert.deepEqual([ran, stopped], [2, 2]); lift(39, 700); lift(39, 800, { cancelable: false }); lift(39, 800, { touches: [{}] }); assert.deepEqual([ran, stopped], [2, 2]); p.onClick(); assert.equal(ran, 3);
});
