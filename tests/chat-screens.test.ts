import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { place } from './browser.ts';
import type { HookEvent, Topic } from '../shared/types.ts';

const { useApp } = await import('../src/lib/store.ts');
const { Chat } = await import('../src/screens/Chat.tsx' as string);
const { Viewer } = await import('../src/ui/Viewer.tsx' as string);
const { standalone } = await import('../src/ui/Mermaid.tsx' as string);
// Server rendering reads the store's first state, so that is the one to fill.
const given = (s: Partial<ReturnType<typeof useApp.getState>>) => void Object.assign(useApp.getInitialState(), s);
const topic = (o: Partial<Topic> = {}): Topic => ({ id: 't:1', kind: 'topic', threadId: '1', name: 'Payment', color: '#2dd4bf', sessionId: 's2', lockedTo: null, model: null, turn: 'idle', turnStartedAt: null, unread: 0, openCards: 0, last: null, pinned: false, muted: false, notesOnly: false, category: null, away: null, bot: null, ...o });
const event: HookEvent = { id: 'ev:1', source: 'shop', type: 'paid', title: 'RM500 paid', body: '', url: null, severity: 'good', topicId: 't:1', at: 1000, test: false };
given({ topics: [topic()], feeds: { 't:1': { items: [{ type: 'event', at: 1000, event }], before: null, loaded: true, error: null } } });

test('a payment alert shows inside its topic', () => { place('/t/t%3A1'); assert.match(renderToStaticMarkup(h(Chat, { id: 't:1' })), /RM500 paid/); });

test('the ticking timer is not read out, and there is one quiet place for "Hermes replied"', () => {
  given({ turns: { 't:1': { topicId: 't:1', state: 'working', startedAt: Date.now() - 5000, draft: '', steps: [], note: null } } });
  const out = renderToStaticMarkup(h(Chat, { id: 't:1' })); given({ turns: {} });
  assert.match(out, /<span class="muted" data-num="true" aria-hidden="true">5s<\/span>/); assert.match(out, /<p class="vh" role="status"><\/p>/);
});

test('a message that did not go out can be sent again or taken away', () => {
  given({ feeds: { 't:1': { items: [{ type: 'message', at: 1000, message: { id: 's:c1', clientId: 'c1', topicId: 't:1', role: 'you', text: 'hi', at: 1000, media: [], via: 'app', delivery: 'failed' } }], before: null, loaded: true, error: null } } });
  place('/t/t%3A1'); assert.match(renderToStaticMarkup(h(Chat, { id: 't:1' })), /Try again<\/button><button[^>]*>Remove<\/button>/);
});

test('the voice button stays when something is typed, and nothing goes out while words are being written down', async () => {
  const { draft, edit, useDrafts } = await import('../src/lib/draft.ts'); const show = () => (Object.assign(useDrafts.getInitialState(), useDrafts.getState()), renderToStaticMarkup(h(Chat, { id: 't:1' }))); const button = (out: string, label: string) => new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(out)?.[0];
  place('/t/t%3A1'); assert.ok(button(show(), 'Voice note')); assert.ok(!button(show(), 'Send'));
  edit('t:1', { text: 'First part' }); assert.ok(button(show(), 'Add by voice')); assert.doesNotMatch(button(show(), 'Add by voice')!, /disabled/); assert.doesNotMatch(button(show(), 'Send')!, /disabled/);
  edit('t:1', { busy: 'Writing it down' }); assert.match(button(show(), 'Add by voice')!, /disabled/); assert.match(button(show(), 'Send')!, /disabled/); assert.match(show(), />Cancel<\/button>/);
  // A recording that is not text yet stays in sight, also while Hermes works and next to another one.
  given({ turns: { 't:1': { topicId: 't:1', state: 'working', startedAt: Date.now(), draft: '', steps: [], note: null } } }); edit('t:1', { busy: '', notes: [new Blob(['a'])] }); assert.match(show(), />Voice note not sent yet</); edit('t:1', { notes: [new Blob(['a']), new Blob(['b'])] }); assert.match(show(), />2 voice notes not sent yet</); given({ turns: {} });
  edit('t:1', { text: '', notes: [] }); assert.equal(draft('t:1').text, '');
});

test('an older session is read only and has a way back', () => {
  place('/t/t%3A1?session=s1'); const old = renderToStaticMarkup(h(Chat, { id: 't:1' })); assert.match(old, /Back to now/); assert.doesNotMatch(old, /<textarea/);
  place('/t/t%3A1?at=5000'); const then = renderToStaticMarkup(h(Chat, { id: 't:1' })); assert.match(then, /Go to latest/); assert.doesNotMatch(then, /<textarea/);
  place('/t/t%3A1'); assert.match(renderToStaticMarkup(h(Chat, { id: 't:1' })), /<textarea/);
});

test('an SVG opens as a picture, in a dialog that can sit above a sheet', () => {
  const out = renderToStaticMarkup(h(Viewer, { file: { id: 'f1', name: 'flow.svg', mime: 'image/svg+xml', kind: 'diagram' }, onClose() {} }));
  assert.match(out, /<dialog class="viewer" data-pic/); assert.match(out, /class="stage gal"/); assert.doesNotMatch(out, /<pre|<iframe|Opening/);
});

test('a saved diagram carries its own size and paper colour', () => {
  const out = standalone('<svg id="m1" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 300px;" viewBox="0 0 299.5 80"><g style="x"/></svg>', '#ffffff');
  assert.match(out, /^<svg id="m1" xmlns="[^"]+" viewBox="0 0 299\.5 80" width="300" height="80" style="background:#ffffff"><g style="x"\/>/);
});
