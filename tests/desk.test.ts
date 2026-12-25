import { g, place } from './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';
import type { Topic } from '../shared/types.ts';

const { useApp } = await import('../src/lib/store.ts');
const { fits, Jump, step } = await import('../src/ui/Desk.tsx' as string);
const { sideOf, room } = await import('../src/designs/room/index.tsx' as string);
const topic = (id: string, name: string, at: number): Topic => ({ id, kind: 'topic', threadId: id, name, color: '#2dd4bf', sessionId: null, lockedTo: null, model: null, turn: 'idle', turnStartedAt: null, unread: 0, openCards: 0, last: { role: 'assistant', text: 'x', at }, pinned: false }) as unknown as Topic;
Object.assign(useApp.getInitialState(), { topics: [topic('t:1', 'Payment', 1000), topic('t:2', 'Content Ideas', 9000)] });

test('the jump box finds a chat by any words in its name', () => { assert.ok(fits('Content Automation HAM', 'ham cont')); assert.ok(fits('Payment', '')); assert.ok(!fits('Payment', 'pay x')); });

test('the jump box lists chats newest first, then pages, with the first one ready for Enter', () => {
  const out = draw(h(Jump, { onClose() {} })); assert.ok(out.indexOf('Content Ideas') < out.indexOf('Payment')); assert.ok(out.indexOf('Payment') < out.indexOf('Schedule'));
  assert.equal(out.match(/aria-selected="true"/g)?.length, 1); assert.match(out, /id="jump-0" role="option" aria-selected="true"/); assert.match(out, /aria-activedescendant="jump-0"/);
});

test('stepping goes one along the list on screen and stops at its ends', () => {
  const was = g.document.querySelectorAll; let went = ''; let here = 1;
  g.document.querySelectorAll = () => ['a', 'b', 'c'].map((n, i) => ({ hasAttribute: () => i === here, click() { went = n; }, scrollIntoView() {} }));
  assert.ok(step(1)); assert.equal(went, 'c'); step(-1); assert.equal(went, 'a'); went = ''; here = 2; assert.ok(step(1)); assert.equal(went, ''); g.document.querySelectorAll = () => []; assert.equal(step(1), false); g.document.querySelectorAll = was;
});

test('each page of the Common Room has the right list beside it on a big screen', () => {
  for (const [path, id, want] of [['/', null, 'chats'], ['/t/t%3A1', 't:1', 'chats'], ['/more', null, 'more'], ['/crons/1', null, 'more'], ['/settings', null, 'more'], ['/files', null, ''], ['/today', null, ''], ['/inbox', null, ''], ['/bots/quo', null, null]] as const) assert.equal(sideOf(path, id), want, path);
  place('/settings'); const out = draw(h(room.Frame as never, { path: '/settings', topic: null, view: 'page', wide: true, banner: null, bare: false, waiting: 2, chat: null, page: h('p', null, 'x') } as never));
  assert.match(out, /class="rail"/); assert.doesNotMatch(out, /class="rdock"/); assert.match(out, /aria-current="page" href="\/settings"|href="\/settings"[^>]*aria-current="page"/);
});
