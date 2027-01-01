import './browser.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement as h, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';
import { g, place } from './browser.ts';
import type { Topic } from '../shared/types.ts';
import type { Design } from '../src/designs/index.tsx';

const { useApp } = await import('../src/lib/store.ts');
const { DESIGNS, Picker } = (await import('../src/designs/index.tsx' as string)) as { DESIGNS: Design[]; Picker: ComponentType<{ onClose: () => void }> };
const { More } = await import('../src/screens/More.tsx' as string);
const { applyDesign, switchDesign } = await import('../src/lib/design.ts');
const { PLACES } = await import('../src/designs/nav.ts');
const topic = (id: string, name: string, o: Partial<Topic> = {}) => ({ id, kind: 'topic', threadId: id, name, color: '#888', sessionId: 's', lockedTo: null, model: null, turn: 'idle', turnStartedAt: null, unread: 0, openCards: 0, last: null, pinned: false, archived: false, muted: false, ...o }) as Topic;
const topics = [topic('dm', 'Hermes', { kind: 'dm' }), topic('t:1', 'Payment', { unread: 3 }), topic('t:2', 'Meta Ads', { turn: 'working' }), topic('t:3', 'Quotation', { turn: 'waiting' })];
const born = Date.now(); const card = (id: string, title: string) => ({ id, source: 'mail', topicId: 't:1', title, body: '', media: [], actions: [{ id: 'y', label: 'Yes', style: 'primary', kind: 'press' }], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: born - 6e4, updatedAt: 1 });
Object.assign(useApp.getInitialState(), { topics, open: [{ ...card('c1', 'Pay the invoice?'), createdAt: Date.now() }, { ...card('c2', 'Send the draft?'), createdAt: Date.now() - 60_000 }], synced: true });
const { Draws, Where } = await import('../src/ui/Stack.tsx' as string);
/** A frame with one page open in it. `shows`: what stands there in place of the real page. */
const frame = (d: Design, { shows = 'the page', ...o }: { shows?: ReactNode; path?: string; [k: string]: unknown } = {}) => draw(h(Draws.Provider, { value: () => shows }, h(Where.Provider, { value: { here: { k: 'k', url: o.path ?? '/', trail: [], way: 'none' }, away: false } }, h(d.Frame, { path: '/', topic: null, view: 'home', wide: false, banner: null, bare: false, waiting: 2, page: false, ...o } as never))));
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

for (const d of DESIGNS) {
  test(`${d.name}: home reaches every topic, every place, and the design picker, on a phone and on a computer`, () => {
    place('/');
    for (const wide of [false, true]) {
      const out = frame(d, { wide });
      for (const t of topics) assert.ok(out.includes(`href="/t/${encodeURIComponent(t.id)}"`), `${t.name}, wide ${wide}`);
      const doors = out + (d.More ? draw(h(d.More)) : ''); for (const [to] of PLACES) assert.ok(doors.includes(`href="${to}"`), `${to}, wide ${wide}`);
      for (const l of ['Change design', 'Search', 'New']) assert.match(out, new RegExp(`aria-label="${l}`), l); assert.match(out, /aria-label="Call/);
    }
  });
  test(`${d.name}: a chat or a page gets the room, and what is said above it stays`, () => {
    const page = frame(d, { path: '/files', page: true, banner: h('p', null, 'offline') }); assert.match(plain(page), /offline/); assert.match(plain(page), /the page/);
    assert.match(plain(frame(d, { path: '/t/t%3A1', topic: 't:1', shows: 'the chat', bare: true })), /the chat/); assert.match(plain(frame(d, { path: '/t/t%3A1', topic: 't:1', shows: 'the chat', wide: true })), /the chat/);
  });
  test(`${d.name}: More leads to the vault, and what needs an answer is all there`, () => {
    assert.match(draw(h(d.More ?? More)), /href="\/vault"/);
    if (d.Inbox) { place('/inbox?card=c2'); const out = plain(draw(h(d.Inbox))); assert.match(out, /Pay the invoice\?/); assert.match(out, /Send the draft\?/); place('/'); }
  });
}

test('the picker shows every design and marks the one in use', () => {
  const out = draw(h(Picker, { onClose() {} })); for (const d of DESIGNS) assert.ok(out.includes(d.name)); assert.equal(out.match(/aria-pressed="true"/g)?.length, 1);
});
const { cast, CLAY, fresh } = await import('../src/designs/room/Head.tsx' as string); const { fileName } = await import('../src/designs/room/index.tsx' as string); const room = DESIGNS.find((d) => d.id === 'room')!;
/** The row of one chat, cut out of the list. */
const rowOf = (out: string, id: string) => out.split('<article').find((a) => a.includes(`href="/t/${encodeURIComponent(id)}"`))!;
const withState = (o: object, run: () => void) => { const s = useApp.getInitialState() as any; const was = { ...s }; Object.assign(s, o); try { run(); } finally { Object.assign(s, was); } };
test('Common Room: each row says bot or session, and shows the thing they can do about it', () => {
  place('/'); const file = { id: 'f1', name: 'Lesson.pdf', kind: 'document', mime: 'application/pdf', at: Date.now() };
  const list = [topics[0], topics[1], topic('t:2', 'Meta Ads', { turn: 'working', plan: { done: 3, total: 4 } }), topic('t:4', 'Lead', { turn: 'working' }), topic('t:5', 'Notes', { file }), topic('t:6', 'Old', { file: { ...file, at: Date.now() - 9 * 864e5 } })];
  withState({ topics: list }, () => {
    const out = frame(room); assert.match(plain(rowOf(out, 'dm')), /Hermes \/ Bot/); assert.match(plain(rowOf(out, 't:1')), /Payment \/ Session/);
    const ask = rowOf(out, 't:1'); assert.match(plain(ask), /Pay the invoice\?.*Review.*Later.*1 more/);
    assert.match(rowOf(out, 't:2'), /aria-valuemax="4" aria-valuenow="3"/); assert.match(plain(rowOf(out, 't:2')), /3 of 4/); const open = rowOf(out, 't:4'); assert.match(open, /role="progressbar"/); assert.ok(!open.includes('aria-valuenow'), 'no number is made up');
    assert.match(rowOf(out, 't:5'), /aria-label="Open Lesson\.pdf"/); assert.ok(!rowOf(out, 't:6').includes('Open Lesson'));
  });
});
test('Common Room: the header shows categories once there is one, and a bot in the list opens its chat', () => {
  place('/'); assert.ok(!frame(room).includes('class="tabset"')); withState({ me: { settings: { categories: [{ id: 'w', name: 'Work' }] } } }, () => { const some = frame(room); assert.ok(some.includes('data-cat="w"') && !some.includes('New category'), 'a category is made from the options of a chat'); });
  withState({ topics: [...topics, topic('bot:quill', 'Quill', { kind: 'bot', bot: { id: 'quill', role: 'Writes', paused: false } })] }, () => { const list = frame(room); assert.ok(list.includes('href="/t/bot%3Aquill"') || list.includes('href="/t/bot:quill"')); assert.ok(!list.includes('href="/bots/quill"')); });
});
test('Common Room: a chat that works while something waits on you shows both', () => {
  place('/'); const run = (o: object) => { let out = ''; withState({ topics: [topics[0], topic('t:1', 'Payment', o)] }, () => { out = rowOf(frame(room), 't:1'); }); return out; };
  const on = run({ turn: 'working' }); assert.match(on, /role="progressbar"/); assert.match(plain(on), /Thinking.*Pay the invoice\?.*Review.*Later.*1 more/); assert.ok(on.indexOf('progressbar') < on.indexOf('Pay the invoice?'));
  assert.match(plain(run({ turn: 'working', plan: { done: 3, total: 4 } })), /3 of 4/);
  const next = run({ turn: 'queued' }); assert.match(plain(next), /Next in line.*Pay the invoice\?.*Review/); assert.ok(!next.includes('progressbar'));
  for (const turn of ['idle', 'waiting']) { const out = run({ turn }); assert.ok(!out.includes('progressbar'), turn); assert.match(plain(out), /Review/); }
});
test('Common Room: everyone has their own head, and a new chat never takes one they know', () => {
  const some = [topic('dm', 'Hermes', { kind: 'dm' }), topic('t:2', 'Garden plan'), topic('t:12', 'Invoices'), topic('t:56', 'Payment'), topic('t:34', 'Website', { lockedTo: 'dev' }), topic('t:900', 'Garden'), topic('t:901', 'Holiday')]; const bots = ['default', 'quill', 'dev'];
  const was = cast(some, bots); const own = some.filter((t) => !t.lockedTo).map((t) => was.get(t.id)); assert.equal(new Set(own).size, own.length); assert.equal(was.get('t:34'), was.get('bot:dev')); assert.equal(was.get('t:56'), 'cash');
  const app = (id: string, name: string) => topic(`app:${id}`, name, { kind: 'app' }); const known = Object.fromEntries(cast([...some, app('a', 'Garden two'), app('b', 'House')], bots)); 
  // One added, one renamed, one put away, one bot more: nobody else changes.
  const now = cast([topic('t:950', 'Payment two'), ...some.filter((t) => t.id !== 't:900').map((t) => (t.id === 't:56' ? { ...t, name: 'Money in' } : t)).toReversed(), app('b', 'House')], [...bots, 'newbot'], known);
  for (const [id, l] of Object.entries(known)) assert.equal(now.get(id), l, id); assert.ok(!Object.values(known).includes(now.get('t:950')));
  assert.deepEqual(Object.keys(fresh(now, some, known)).sort(), ['bot:newbot', 't:950']);
  const many = cast(Array.from({ length: 60 }, (_x, i) => topic(`t:${i}`, `Chat ${i}`)), bots); for (const l of many.values()) assert.ok(l in CLAY);
  for (const l of Object.keys(CLAY)) assert.ok(fs.existsSync(path.join(import.meta.dirname, `../src/designs/room/heads/${l}.webp`)), l);
  for (const l of [...Object.keys(CLAY), 'wingl', 'wingr']) assert.ok(fs.existsSync(path.join(import.meta.dirname, `../src/designs/academy/crew/${l}.webp`)), `academy ${l}`);
});
test('Common Room: a question with no chat still shows, and one that may have gone out is not offered for later', () => {
  place('/'); withState({ topics: [], open: [{ ...card('c9', 'Reply to Aina?'), topicId: null, state: 'unknown' }] }, () => { const out = plain(frame(room)); assert.match(out, /Not confirmed: Reply to Aina\?/); assert.match(out, /Review/); assert.ok(!/Later/.test(out)); assert.ok(!out.includes('Nothing needs you')); });
});
test('Common Room: the strip behind the clock is the header\'s colour, and the page cannot be scrolled past its dock', () => {
  // iOS paints the strip behind the clock in the page's own colour, so that has to be the header's.
  const css = fs.readFileSync(path.join(import.meta.dirname, '../src/designs/room/room.css'), 'utf8'); assert.match(css, /:root:root\[data-design='room'\] \{ background: var\(--night\)/);
  // The fade behind the dock ends at the screen's edge; any lower and the whole page, header too, can be scrolled.
  assert.match(css, /\.rdock::before \{[^}]*inset: -34px -14px calc\(-1 \* var\(--low\)\)/); assert.ok(!/\.rdock \{[^}]*bottom:/.test(css));
});
test('Common Room: a file goes by a name they can read', () => {
  assert.equal(fileName({ name: 'Lesson.pdf', kind: 'document' }), 'Lesson.pdf'); assert.equal(fileName({ name: 'generated_0a1b2c.png', kind: 'image' }), 'Picture'); assert.equal(fileName({ name: '0f8b1c2d3e4f5a6b7c8d.mp4', kind: 'video' }), 'Video');
});
test('one tap changes the whole app and is remembered; a design this version does not have falls back', () => {
  let closed = 0; switchDesign('crew', { x: 1, y: 1 }, () => closed++); assert.equal(closed, 1); assert.equal(g.document.documentElement.dataset.design, 'crew'); assert.equal(g.localStorage.getItem('design'), 'crew');
  applyDesign('gone'); assert.equal(g.document.documentElement.dataset.design, 'room');
});
test('a design keeps its colours to itself', () => {
  for (const id of ['crew', 'room', 'academy']) {
    const css = fs.readFileSync(path.join(import.meta.dirname, `../src/designs/${id}/${id}.css`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); let depth = 0; let head = ''; const heads: string[] = [];
    for (const c of css) { if (c === '{') { if (!depth || (depth === 1 && heads.at(-1)?.startsWith('@media'))) heads.push(head.trim()); depth++; head = ''; } else if (c === '}') { depth--; head = ''; } else if (c === ';') head = ''; else head += c; }
    for (const s of heads) assert.ok(s.startsWith('@') || s.includes(`[data-design='${id}']`) || /^(from|to|\d+%)/.test(s), s);
  }
});
test('a choice the computer never heard about is sent again and is not undone by the old one', async () => {
  const { followDesign } = await import('../src/designs/index.tsx' as string); const { due, setDue } = await import('../src/lib/design.ts'); const sent: string[] = []; const was = g.fetch;
  g.fetch = async (_u: string, o: any) => { sent.push(o.body); return new Response('{}', { headers: { 'content-type': 'application/json' } }); }; g.document.querySelector = () => null; g.document.activeElement = null;
  try {
    applyDesign('crew'); setDue('crew'); followDesign('glass'); assert.equal(g.document.documentElement.dataset.design, 'crew'); assert.deepEqual(sent, ['{"design":"crew"}']); await new Promise((r) => setTimeout(r, 5)); assert.equal(due(), '');
    followDesign('glass'); assert.equal(g.document.documentElement.dataset.design, 'glass'); // another device's choice
    g.document.activeElement = { matches: () => true }; followDesign('crew'); assert.equal(g.document.documentElement.dataset.design, 'glass'); // not while they type
  } finally { g.fetch = was; setDue(''); applyDesign('glass'); }
});
test('everyone starts with Common Room, in the page, on the computer and in the colours around the app', async () => {
  const { FIRST } = await import('../src/lib/design.ts'); const { DEFAULTS } = await import('../server/settings.ts'); const at = (f: string) => fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8');
  assert.equal(FIRST, 'room'); assert.equal(DEFAULTS.design, FIRST); assert.ok(at('public/theme.js').includes(`localStorage.getItem('design') || '${FIRST}'`)); assert.equal(DESIGNS[0].id, FIRST);
  const m = JSON.parse(at('public/manifest.webmanifest')); applyDesign(FIRST); assert.equal(m.background_color, '#07070d'); assert.equal(at('index.html').match(/name="theme-color"[^>]*content="#07070d"/g)?.length, 2); applyDesign('glass');
});

test('a group is called a group in the list of chats, not a session', () => {
  place('/'); const was = useApp.getState().topics; const room = DESIGNS.find((d) => d.id === 'room')!;
  Object.assign(useApp.getInitialState(), { topics: [topic('group:a', 'Launch plan', { kind: 'group', threadId: null, group: { members: [] } } as never), topic('t:1', 'Payment')] });
  try { const out = plain(frame(room)); assert.match(out, /Launch plan \/ Group/); assert.match(out, /Payment \/ Session/); } finally { Object.assign(useApp.getInitialState(), { topics: was }); }
});

const academy = DESIGNS.find((d) => d.id === 'academy')!;
test('Academy: what waits lies on top as one card that says how many there are, and it can be answered there', () => {
  place('/'); withState({ open: [card('c1', 'Pay the invoice?'), card('c2', 'Keep the old plan?')].map((c) => ({ ...c, topicId: 't:1' })) }, () => {
    const out = frame(academy); const deck = out.split('<section class="deck"')[1].split('</section>')[0]; assert.equal(deck.match(/<article/g)?.length, 1); assert.match(plain(deck), /Review.*Later.*2 waiting/); assert.match(deck, /aria-expanded="false" aria-label="Show all 2"/);
  });
  withState({ open: [] }, () => assert.ok(!frame(academy).includes('class="deck"')));
});
test('Academy: progress has a number only when Hermes keeps a list', () => {
  place('/'); withState({ topics: [topic('t:2', 'Meta Ads', { turn: 'working', plan: { done: 3, total: 4 } }), topic('t:4', 'Lead', { turn: 'working' })] }, () => {
    const out = frame(academy); const on = rowOf(out, 't:2'); assert.match(on, /aria-valuemax="4" aria-valuenow="3"/); assert.equal(on.match(/data-done/g)?.length, 3); assert.match(plain(on), /3 of 4/); const open = rowOf(out, 't:4'); assert.match(open, /role="progressbar"/); assert.ok(!open.includes('aria-valuenow'), 'no number is made up');
  });
});
