import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Here, Way } from '../src/lib/router.ts';

const g = globalThis as any; const put = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
/** The browser's own history, and how often it was asked to go back by itself. */
const list: { state: any; url: string }[] = [{ state: null, url: '/' }]; let at = 0; let asked = 0; const heard = new Set<(e?: unknown) => void>();
const move = () => { const [p, q] = list[at].url.split('?'); Object.assign(g.location, { pathname: p, search: q ? `?${q}` : '' }); };
put('history', { get state() { return list[at].state; }, pushState(state: any, _: string, url: string) { list.splice(at + 1); list.push({ state, url }); at++; move(); }, replaceState(state: any, _: string, url: string) { list[at] = { state, url: url || list[at].url }; move(); }, back() { asked++; at--; move(); heard.forEach((f) => f()); } });
put('addEventListener', (n: string, f: () => void) => { if (n === 'popstate') heard.add(f); }); put('document', { ...g.document, querySelectorAll: () => [], querySelector: () => null });
const iPhone = (on: boolean) => put('navigator', { standalone: on || undefined });
const { go, back, under } = await import('../src/lib/router.ts'); const { settled, step, wayOf } = await import('../src/ui/Stack.tsx' as string) as typeof import('../src/ui/Stack.tsx');
const where = () => g.location.pathname + g.location.search; const trail = () => list[at].state.l.map((s: { u: string }) => s.u);

test('from the Home Screen the way back is kept in one entry, so iOS has no old page to hold up', () => {
  iPhone(true); go('/files?topic=a'); go('/t/a'); go('/bots/x'); assert.equal(list.length, 1); assert.deepEqual(trail(), ['/', '/files?topic=a', '/t/a']); assert.equal(under(), '/t/a'); const mine = list[0].state.l[1].k;
  back('/bots'); assert.equal(where(), '/t/a', 'where they came from, not the parent'); back(); assert.equal(where(), '/files?topic=a'); assert.equal(list[0].state.k, mine, 'the very same visit'); back(); assert.equal(where(), '/'); assert.equal(asked, 0); assert.equal(list.length, 1);
  back('/more'); assert.equal(where(), '/more', 'with nothing under it the parent it is'); go('/');
});
test('the list of pages does not grow for ever', () => { for (let i = 0; i < 90; i++) go(`/t/${i}`); assert.equal(trail().length, 40); assert.equal(under(), '/t/88'); });
test('an entry from before the app kept its own list still goes back the browser\'s way', () => {
  list.splice(0, 9, { state: { k: 'a', d: 0 }, url: '/' }, { state: { k: 'b', d: 1 }, url: '/more' }); at = 1; move(); back('/'); assert.equal(asked, 1); assert.equal(where(), '/');
});
test('in a browser every page is an entry of its own', () => {
  iPhone(false); list.splice(0, 9, { state: { k: 'a', d: 0, l: [] }, url: '/' }); at = 0; move(); asked = 0; go('/more'); go('/crons'); assert.equal(list.length, 3); assert.deepEqual(trail(), ['/', '/more']); back('/more'); assert.equal(asked, 1); assert.equal(where(), '/more'); back(); assert.equal(where(), '/');
});
test('nothing leads back into a call', () => {
  for (const on of [true, false]) { iPhone(on); list.splice(0, 9, { state: { k: 'a', d: 0, l: [] }, url: '/' }); at = 0; move(); go('/t/a'); go('/call/a'); go('/t/b?card=c'); assert.deepEqual(trail(), ['/', '/t/a']); back(); assert.equal(where(), '/t/a'); }
});
test('the same page with another card on it is not one more page', () => { go('/inbox'); const n = trail().length; go('/inbox?card=1'); go('/inbox?card=2'); assert.equal(trail().length, n); });

test('a page further in slides over, a tab stands beside the other, and Back is the same way round', () => {
  assert.equal(wayOf('in', '/', '/t/a'), 'in'); assert.equal(wayOf('out', '/t/a', '/'), 'out'); assert.equal(wayOf('in', '/more', '/crons'), 'in'); assert.equal(wayOf('in', '/', '/today'), 'right'); assert.equal(wayOf('out', '/today', '/'), 'left');
  assert.equal(wayOf('in', '/', '/inbox?card=c'), 'right'); assert.equal(wayOf('in', '/crons', '/files'), 'fade'); assert.equal(wayOf('out', '/files', '/crons'), 'fade');
  // The files of one chat are a step further in from that chat, not the tab.
  assert.equal(wayOf('in', '/t/a', '/files?topic=a'), 'in'); assert.equal(wayOf('out', '/files?topic=a', '/t/a'), 'out');
  assert.equal(wayOf('swap', '/archive/x', '/t/a'), 'fade'); assert.equal(wayOf('none', '/crons', '/more'), null, 'the browser has moved it already');
});

/** Goes through pages the way the app does, and gives what is alive after each. */
const walk = (alone = false, flat: (p: string) => boolean = (p) => p === '/') => {
  let now: any = { here: null, all: [], at: '', from: null, kind: null }; const l: { k: string; u: string }[] = []; let n = 0;
  const set = (url: string, k: string, way: Way) => { const here: Here = { k, url, trail: l.slice(0, -1), way }; now = step(now, here, flat, false, alone); return now; };
  return { in: (u: string) => { const k = `k${n++}`; l.push({ k, u }); return set(u, k, l.length === 1 ? 'none' : 'in'); }, out: () => { l.pop(); const s = l.at(-1)!; return set(s.u, s.k, 'out'); }, urls: () => now.all.map((x: { url: string }) => x.url), rest: () => { now = settled(now, flat); } };
};
test('the page they came from stays alive, and Back finds that very one', () => {
  const w = walk(); const home = w.in('/').all[0]; w.in('/t/a'); const chat = w.in('/files?topic=a').all.find((x: any) => x.url === '/t/a')!; w.rest(); assert.deepEqual(w.urls(), ['/', '/t/a', '/files?topic=a']);
  const back1 = w.out(); assert.equal(back1.at, chat.id); assert.equal(back1.kind, 'out'); assert.equal(back1.woke, true); assert.deepEqual(w.urls(), ['/', '/t/a', '/files?topic=a'], 'the one they leave is still there while it slides off'); w.rest(); assert.deepEqual(w.urls(), ['/', '/t/a']);
  const end = w.out(); assert.equal(end.at, home.id); assert.equal(end.anew, false, 'and is not scrolled to the top');
});
test('the chats are there once however often he passes them, and a new visit starts at the top', () => {
  const w = walk(); w.in('/'); w.in('/t/a'); const again = w.in('/'); assert.equal(again.anew, true); w.rest(); assert.equal(w.urls().filter((u: string) => u === '/').length, 1); assert.equal(w.out().at, again.all.find((x: any) => x.url === '/t/a')!.id);
});
test('only a few pages are kept, never the vault, and one that was let go is drawn as they left it', () => {
  const w = walk(); for (const u of ['/', '/t/a', '/t/b', '/t/c', '/t/d', '/t/e']) { w.in(u); w.rest(); } assert.deepEqual(w.urls(), ['/', '/t/b', '/t/c', '/t/d', '/t/e']); for (let i = 0; i < 3; i++) { w.out(); w.rest(); } const old = w.out(); assert.equal(old.all.find((x: any) => x.id === old.at)!.again, true);
  const v = walk(); v.in('/'); v.in('/vault'); v.in('/t/a'); v.rest(); assert.deepEqual(v.urls(), ['/', '/t/a']);
});
test('two visits to the same address are two pages', () => { const w = walk(); w.in('/'); w.in('/t/a'); w.in('/bots/a'); w.in('/t/a'); w.rest(); assert.deepEqual(w.urls(), ['/', '/t/a', '/bots/a', '/t/a']); });
test('opened from an alert only that chat is drawn, not the list behind it', () => { const w = walk(); assert.deepEqual(w.in('/t/a').all.map((x: any) => x.url), ['/t/a']); });
test('a big screen has one page and nothing moves', () => { const w = walk(true); w.in('/'); const n = w.in('/t/a'); assert.equal(n.kind, null); assert.deepEqual(w.urls(), ['/t/a']); w.in('/crons'); assert.deepEqual(w.urls(), ['/crons']); });
test('where the assistant opens inside the first page, going there moves nothing', () => { const w = walk(false, (p) => p === '/' || p === '/t/pa'); w.in('/'); const n = w.in('/t/pa'); assert.equal(n.kind, null); assert.deepEqual(w.urls(), ['/t/pa']); });
