import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Topic } from '../shared/types.ts';

const { inCat, listed, useAsked, whoIn } = await import('../src/lib/chats.ts'); const { LONG, watchHolds } = await import('../src/lib/hold.ts'); const { parting } = await import('../src/ui/ChatMenu.tsx' as string);
const t = (o: Partial<Topic>) => ({ id: 't:1', kind: 'topic', name: 'Payment', category: null, away: null, bot: null, ...o }) as Topic; const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('the list leaves out what was put away, and a category shows only its own', () => {
  const all = [t({ id: 'a', category: 'w' }), t({ id: 'b', away: 'archived', category: 'w' }), t({ id: 'c', away: 'removed' }), t({ id: 'd' })]; assert.deepEqual(listed(all)!.map((x) => x.id), ['a', 'd']);
  assert.deepEqual(inCat(listed(all)!, { id: 'w', name: 'Work' }).map((x) => x.id), ['a']); assert.equal(inCat(all, null).length, 4); assert.equal(listed(null), null);
  assert.equal(whoIn(t({ kind: 'bot', name: 'Quill' })), 'Quill'); assert.equal(whoIn(t({})), 'Hermes'); assert.equal(whoIn(undefined), 'Hermes');
});
test('deleting says what really happens to each kind of chat', () => {
  assert.match(parting(t({ kind: 'app', name: 'Trip' })).text, /for good/); assert.match(parting(t({ kind: 'bot', name: 'Quill' })).text, /Quill itself stays/); const soft = parting(t({})); assert.equal(soft.yes, 'Remove from list'); assert.match(soft.text, /Telegram and Hermes keep everything/);
});

/** A row, and what is under the finger in it. */
function stage() {
  const doc = new EventTarget(); const marks: string[] = []; const row: any = { dataset: { chat: 't:1' }, setAttribute: (k: string) => marks.push(k), removeAttribute() {}, getBoundingClientRect: () => ({ left: 10, top: 20, height: 40 }) }; const el = (inside = '') => ({ closest: (s: string) => (s.startsWith('[data-chat]') ? row : inside ? { hasAttribute: () => false } : null) });
  const send = (type: string, o: object = {}, target: any = el()) => { const e = new Event(type, { cancelable: true }); Object.defineProperty(e, 'target', { value: target }); Object.assign(e, { touches: [], ...o }); doc.dispatchEvent(e); return e; }; const at = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });
  const stop = watchHolds(doc as Document); useAsked.setState({ now: null }); return { send, at, el, stop };
}
test('a resting finger opens the options and does not open the chat; a tap, a scroll or a button does not', async () => {
  const s = stage(); const now = () => useAsked.getState().now;
  s.send('touchstart', s.at(50, 50)); await nap(60); assert.equal(s.send('touchend').defaultPrevented, false); await nap(LONG); assert.equal(now(), null);
  s.send('touchstart', s.at(50, 50)); s.send('touchmove', s.at(50, 66)); await nap(LONG + 40); assert.equal(now(), null); s.send('touchend');
  s.send('touchstart', s.at(50, 50), s.el('button')); await nap(LONG + 40); assert.equal(now(), null); s.send('touchend');
  s.send('touchstart', s.at(50, 50)); s.send('touchmove', s.at(54, 53)); await nap(LONG + 40); assert.deepEqual(now(), { chat: 't:1', part: 'menu', at: undefined }); assert.equal(s.send('touchend').defaultPrevented, true); assert.equal(s.send('click').defaultPrevented, true); assert.equal(s.send('click').defaultPrevented, false); s.stop();
});
test('a right click opens them at the mouse, the menu key at the row, and Android only once', async () => {
  const s = stage(); const now = () => useAsked.getState();
  assert.equal(s.send('contextmenu', { clientX: 90, clientY: 80 }).defaultPrevented, true); assert.deepEqual(now().now, { chat: 't:1', part: 'menu', at: { x: 90, y: 80 } }); s.send('contextmenu', { clientX: 0, clientY: 0 }); assert.deepEqual((now().now as any).at, { x: 34, y: 40 });
  assert.equal(s.send('contextmenu', { clientX: 9, clientY: 9, shiftKey: true }).defaultPrevented, false); // the browser's own menu is still there
  const n = now().n; s.send('touchstart', s.at(50, 50)); await nap(LONG + 40); s.send('contextmenu', { clientX: 50, clientY: 50, pointerType: 'touch' }); assert.equal(now().n, n + 1); s.stop();
});
