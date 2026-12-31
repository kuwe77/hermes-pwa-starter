import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';

const g = globalThis as any; const put = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
/** One scrolling page, a history that works, and nothing else. */
class Box { scrollTop = 0; scrollLeft = 0; clientHeight = 800; children: Box[] = []; items: { id: string; y: number }[] = []; full: number; feed: boolean; constructor(full: number, feed = false) { this.full = full; this.feed = feed; }
  under = false; get scrollHeight() { return this.full; } closest(s: string) { return s === '.lay[data-off]' && this.under ? {} : null; } matches(s: string) { return s === '.scroll' || (s === '.feed' && this.feed); }
  getBoundingClientRect() { return { top: 100, bottom: 900 }; }
  item = (i: { id: string; y: number }) => ({ dataset: { re: i.id }, getBoundingClientRect: () => ({ top: 100 + i.y - this.scrollTop, bottom: 200 + i.y - this.scrollTop }) });
  querySelectorAll() { return this.items.map(this.item); } querySelector(s: string) { const i = this.items.find((x) => s.includes(`"${x.id}"`)); return i ? this.item(i) : null; } }
let shown: Box[] = []; let watchers: (() => void)[] = []; const heard = new Map<string, Set<(e?: unknown) => void>>();
put('document', { ...g.document, querySelectorAll: (s: string) => (s.startsWith('.lay.base[data-off]') ? shown.filter((b) => b.under) : shown), querySelector: () => ({}) }); put('CSS', { escape: (s: string) => s });
class Watch { f: () => void; constructor(f: () => void) { this.f = f; } observe() { watchers.push(this.f); } disconnect() { watchers = watchers.filter((x) => x !== this.f); } }
put('ResizeObserver', Watch); put('MutationObserver', Watch);
put('addEventListener', (n: string, f: () => void) => { if (!heard.has(n)) heard.set(n, new Set()); heard.get(n)!.add(f); }); put('removeEventListener', (n: string, f: () => void) => heard.get(n)?.delete(f));
const say = (n: string) => [...(heard.get(n) ?? [])].forEach((f) => f()); const list: { state: any; url: string }[] = [{ state: null, url: '/' }]; let at = 0;
const move = () => { const [p, q] = list[at].url.split('?'); Object.assign(g.location, { pathname: p, search: q ? `?${q}` : '' }); };
put('history', { get state() { return list[at].state; }, pushState(state: any, _: string, url: string) { list.splice(at + 1); list.push({ state, url }); at++; move(); }, replaceState(state: any, _: string, url: string) { list[at] = { state, url: url || list[at].url }; move(); }, back() { at--; move(); say('popstate'); }, forward() { at++; move(); say('popstate'); } });
const { go, back } = await import('../src/lib/router.ts'); const { entryNow, hold, returned, useStay, forgetStays } = await import('../src/lib/place.ts');
const see = (...b: Box[]) => { shown = b; hold(); }; const grow = () => [...watchers].forEach((f) => f());

test('Back puts a page where it was, also when the rest of it comes in late; a new visit starts at the top', () => {
  const more = new Box(3000); see(more); more.scrollTop = 640; go('/events'); see(new Box(5000)); assert.equal(shown[0].scrollTop, 0); assert.equal(returned(), false);
  back('/more'); assert.equal(returned(), true); const again = new Box(3000); see(again); assert.equal(again.scrollTop, 640);
  again.scrollTop = 200; grow(); assert.equal(again.scrollTop, 640, 'held while the page is still filling'); say('touchstart'); again.scrollTop = 200; grow(); assert.equal(again.scrollTop, 200, 'a finger ends it');
  go('/events'); see(new Box(5000)); go('/'); const fresh = new Box(3000); see(fresh); assert.equal(fresh.scrollTop, 0); assert.equal(returned(), false);
});
test('Back and forward each remember their own page, and an address that is swapped does not count as coming back', () => {
  const a = new Box(3000); see(a); a.scrollTop = 111; go('/a'); const b = new Box(3000); see(b); b.scrollTop = 222; back(); const a2 = new Box(3000); see(a2); assert.equal(a2.scrollTop, 111);
  g.history.forward(); const b2 = new Box(3000); see(b2); assert.equal(b2.scrollTop, 222); go('/a?x=1', true); assert.equal(returned(), false); const c = new Box(3000); see(c); assert.equal(c.scrollTop, 0);
});
test('a chat comes back to the same message even when older ones were added above; one left at the end opens at the end', () => {
  const chat = new Box(5000, true); chat.items = [{ id: 'm1', y: 0 }, { id: 'm2', y: 2000 }, { id: 'm3', y: 4000 }]; see(chat); chat.scrollTop = 1950; go('/today'); see(new Box(900)); back();
  assert.equal(returned(true), true); const now = new Box(6000, true); see(now); assert.equal(now.scrollTop, 0); now.items = [{ id: 'm0', y: 0 }, { id: 'm1', y: 1000 }, { id: 'm2', y: 3000 }]; grow(); assert.equal(now.scrollTop, 2950);
  now.scrollTop = 5190; go('/today'); see(new Box(900)); back(); assert.equal(returned(), true); assert.equal(returned(true), false); say('touchstart');
});
test('two entries with the same address are still two places, and once a chat is put back it follows new messages again', () => {
  const chat = new Box(5000, true); chat.items = [{ id: 'a', y: 0 }, { id: 'b', y: 2000 }]; go('/t/x'); see(chat); const first = entryNow(); chat.scrollTop = 1950; go('/t/x?session=s'); go('/t/x', true); assert.notEqual(entryNow(), first); chat.scrollTop = 4200;
  back(); assert.equal(entryNow(), first); assert.equal(returned(true), true); see(chat); assert.equal(chat.scrollTop, 1950); say('touchstart'); assert.equal(returned(true), false); assert.equal(returned(), true);
});
test('a page swapped in at the same entry starts fresh', () => {
  let set: (v: string) => void = () => {}; const Words = () => { const [v, s] = useStay('words', ''); set = s; return h('b', null, v || 'none'); };
  go('/t/pa'); draw(h(Words)); set('invoice'); go('/', true); go('/t/pa', true); assert.match(draw(h(Words)), />none</);
});
test('a list that stayed on screen beside the page is left alone', () => {
  const side = new Box(3000); const page = new Box(3000); see(side, page); side.scrollTop = 500; page.scrollTop = 300; go('/b'); see(side, new Box(800)); side.scrollTop = 900; back(); const page2 = new Box(3000); see(side, page2); assert.equal(side.scrollTop, 900); assert.equal(page2.scrollTop, 300); say('touchstart');
});
test('a tab, filter or search is still chosen after Back, and gone on a new visit and after signing out', () => {
  let set: (v: string | ((w: string) => string)) => void = () => {}; const Tab = () => { const [v, s] = useStay('tab', 'on'); set = s; return h('b', null, v); };
  go('/crons'); assert.match(draw(h(Tab)), />on</); set('off'); set((w) => `${w}!`); go('/crons/1'); assert.match(draw(h(Tab)), />on</); back(); assert.match(draw(h(Tab)), />off!</); go('/crons/1'); go('/crons'); assert.match(draw(h(Tab)), />on</);
  back(); back(); assert.equal(returned(), true); forgetStays(); assert.equal(returned(), false); assert.match(draw(h(Tab)), />on</);
});
test('Back from a page opened by an alert goes to its parent', () => { while (at) back(); const n = list.length; list[0].state = { k: 'first', d: 0 }; back('/more'); assert.equal(g.location.pathname, '/more'); assert.equal(at, 0); assert.ok(n >= 1); });
test('a list that stayed under the chat is left exactly as it is', () => {
  const home = new Box(3000); see(home); home.scrollTop = 300; go('/t/x'); const chat = new Box(5000, true); home.under = true; see(chat, home); chat.scrollTop = 4200;
  // Rows above moved meanwhile and the browser kept what was on screen in place.
  home.scrollTop = 340; back(); home.under = false; see(home); assert.equal(home.scrollTop, 340); grow(); assert.equal(home.scrollTop, 340); assert.equal(returned(), true); say('touchstart');
});
test('a list that was drawn anew under the chat is put back like any other', () => {
  const home = new Box(3000); see(home); home.scrollTop = 500; go('/t/x'); const chat = new Box(5000, true); home.under = true; see(chat, home);
  go('/t/pa'); see(new Box(900)); back(); const anew = new Box(3000); anew.under = true; see(new Box(5000, true), anew); assert.equal(anew.scrollTop, 0);
  back(); anew.under = false; see(anew); assert.equal(anew.scrollTop, 500); say('touchstart');
});
