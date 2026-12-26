import './browser.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';
import type { Card } from '../shared/types.ts';
import { ANSWERED, NEITHER, NO, verdict } from '../shared/rules.ts';

const { CardView } = await import('../src/ui/CardView.tsx' as string);
const card = (source: Card['source'], state: Card['state'], result: string | null = null, o: Partial<Card> = {}): Card => ({ id: 'c', source, topicId: null, title: 'T', body: '', media: [], actions: [], state, result, needsYou: false, liveUntil: null, snoozedUntil: null, createdAt: 1, updatedAt: 1, ...o });
const root = path.join(import.meta.dirname, '..');

test('a yes and a no are told apart for every kind of card', () => {
  const yes: [Card['source'], Card['state'], string][] = [['approval', 'done', 'Allowed'], ['question', 'done', 'Blue'], ['question', 'closed', 'Answered in Telegram'], ['pa', 'done', 'Sent'], ['custom', 'done', 'Started'], ['custom', 'working', 'Sending it']];
  for (const [s, st, r] of yes) assert.equal(verdict(card(s, st, r)), 'yes', `${s} ${r}`);
  for (const [s, words] of Object.entries(NO)) for (const w of words!) assert.equal(verdict(card(s as Card['source'], s === 'pa' ? 'closed' : 'done', w)), 'no', `${s} ${w}`);
  // An answer to a question, or what Hermes wrote back, is never read as a refusal.
  assert.equal(verdict(card('question', 'done', 'Rejected')), 'yes'); assert.equal(verdict(card('pa', 'done', 'Rejected')), 'yes');
  assert.equal(verdict(card('event', 'done', 'Test worked: Reject. Nothing was sent.', { test: true })), 'no'); assert.equal(verdict(card('event', 'done', 'Test worked: Post it. Nothing was sent.', { test: true })), 'yes');
});
test('what waits, went wrong, ran out or was put away has no verdict', () => {
  const none: [Card['source'], Card['state'], string | null][] = [['custom', 'open', null], ['approval', 'done', 'Asked Hermes to try again'], ['custom', 'working', null], ['custom', 'failed', 'It did not go out'], ['custom', 'unknown', 'Check it first'], ['custom', 'closed', 'Dismissed'], ['pa', 'closed', 'Too old now'], ['pa', 'late', 'Your words are saved. Nothing is sent yet.'], ['approval', 'closed', 'Answered in Telegram'], ['question', 'closed', 'Stopped'], ['cron', 'info', null]];
  for (const [s, st, r] of none) assert.equal(verdict(card(s, st, r)), null, `${s} ${st} ${r}`);
});
test('the words that mean no are the ones the sources use', () => {
  const all = (dir: string): string => fs.readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : e.name.endsWith('.ts') ? fs.readFileSync(path.join(dir, e.name), 'utf8') : '')).join('\n'); const server = all(path.join(root, 'server'));
  for (const w of [...NO.approval!, ...NO.pa!, ...NEITHER.approval!, ...ANSWERED]) assert.ok(server.includes(`'${w}'`), w);
});
test('the card carries it, with a mark that fits', () => {
  const view = (c: Card) => draw(h(CardView, { card: c })); const yes = view(card('custom', 'done', 'Started')); const no = view(card('custom', 'done', 'Dropped')); const off = view(card('custom', 'closed', 'Dismissed'));
  assert.match(yes, /<article[^>]*data-end="yes"/); assert.match(yes, /lucide-check/); assert.match(no, /<article[^>]*data-end="no"/); assert.match(no, /lucide-x\b/); assert.ok(!off.includes('data-end')); assert.match(off, /lucide-minus/);
});
test('a long draft name stays inside its tab', () => {
  const css = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8'); const bar = /\n\.seg \{([^}]*)\}/.exec(css)![1]; const part = /\n\.seg button \{([^}]*)\}/.exec(css)![1];
  assert.match(bar, /minmax\(min-content, 1fr\)/); assert.ok(!part.includes('nowrap')); assert.match(part, /overflow-wrap: break-word/); assert.match(css, /\.card \.seg \{ grid-auto-columns: minmax\(0, 1fr\); \} \.card \.seg button \{ overflow-wrap: anywhere/);
});
