import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plainly, weigh } from '../server/hermes/answered.ts';
import { cleanUser } from '../server/hermes/clean.ts';
import { pointer } from '../shared/reply.ts';
import type { Card } from '../shared/types.ts';

const press = (id: string, label: string) => ({ id, label, style: 'plain' as const, kind: 'press' as const });
const card = { source: 'question' as const, title: 'The domain is a day old.\n\nHow should I go on?\nReply "skip" to skip this question.', body: '', actions: [press('c0', 'Yes'), press('c1', 'Not now')] };
const allow = (cmd: string) => ({ source: 'approval' as const, title: 'delete in root path', body: `\`\`\`sh\n${cmd}\n\`\`\``, actions: [press('again', 'Ask to try again')] });
const says = (raw: string, c: Parameters<typeof plainly>[0] = card) => plainly(c, { clean: cleanUser(raw) });

test('only a reply to the very question closes it without reading the words', () => {
  assert.equal(says('[Replying to your previous message: "The domain is a day old.\n\nHow should I go on?\n\n1. Yes"]\n\nok'), true);
  assert.equal(says(`${pointer({ id: 'q:1', kind: 'assistant', who: 'Question', text: card.title })}\n\ndo the second`), true);
  assert.equal(says('[Replying to your previous message: "Not set up yet. The page is live."]\n\nmake the title bigger'), null);
  // The same words may be meant for anything else said since.
  assert.equal(says('Yes'), null); assert.equal(says('blur the date too'), null);
});
test('a reply to a report, and what a button on another card sends, never do', () => {
  assert.equal(says(`${pointer({ id: 'ac:1', kind: 'card', who: 'Report', text: 'Re: five courses' })}\n\nyes`), false); assert.equal(says('Yes, do this: Pay the bill'), false);
  assert.equal(says('Answering your earlier question "Which colour?": red'), false); assert.equal(says(`Answering your earlier question "${card.title}": red`), true);
});
test('approvals of the same kind are told apart by their command', () => {
  const quoted = (cmd: string) => `${pointer({ id: 'q:2', kind: 'assistant', who: 'Approval', text: `delete in root path\n\n${allow(cmd).body}` })}\n\nyes`;
  assert.equal(says(quoted('rm -r /srv/a'), allow('rm -r /srv/a')), true); assert.equal(says(quoted('rm -r /srv/b'), allow('rm -r /srv/a')), null);
  assert.equal(says('The approval for this ran out before I answered. If it is still needed, ask me again: delete in root path', allow('rm -r /srv/a')), false);
});
test('what is read comes with the command, every option and what was said just before', async () => {
  const sent: any[] = []; const gw = { rpc: async (_m: string, p: any) => { sent.push(JSON.parse(p.input)); return { text: 'YES' }; } } as any; const r = { clean: cleanUser('Monitors, please') };
  const poll = { question: 'Which?', multi: true, vote: null, options: [{ id: 'c0', label: 'Monitors' }, { id: 'c1', label: 'Backups' }] } as unknown as Card['poll'];
  assert.equal(await weigh(gw, { ...card, actions: [], poll }, r, { before: 'I left it for now.', between: ['Another question?'] }), true); await weigh(gw, allow('rm -r /srv/a'), r, { before: '', between: [] });
  assert.deepEqual([sent[0].options, sent[0].assistant_wrote_just_before, sent[0].shown_in_between], [['Monitors', 'Backups'], 'I left it for now.', ['Another question?']]); assert.deepEqual([sent[1].command, sent[1].options], ['rm -r /srv/a', ['Allow', 'Deny']]);
  await assert.rejects(weigh({ rpc: async () => ({ text: '' }) } as any, card, r, { before: '', between: [] }));
});
