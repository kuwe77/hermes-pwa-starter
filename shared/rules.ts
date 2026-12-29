import type { Card } from './types.ts';

/** What a card says once it was turned down. The words come from the sources, so a test keeps the two lists together. */
export const NO: Partial<Record<Card['source'], string[]>> = {
  approval: ['Denied', 'It had already stopped waiting, so nothing was run'], pa: ['Not useful. Your PA takes note.', 'Your PA will not bring this up again', 'You said no'],
  /** For sources of your own (docs/EXTEND.md). */
  custom: ['Dropped', 'Rejected', 'Skipped', 'Declined', 'Not sent'],
};
/** Over, yet nothing was agreed to or turned down. */
export const NEITHER: Partial<Record<Card['source'], string[]>> = { approval: ['Asked to try again'] };
/** Questions that were answered somewhere else. */
export const ANSWERED = ['Already answered', 'Answered in Telegram', 'Answered in the chat', 'It already has an answer'];
/** How a card ended: `yes` once it is approved, sent or answered, `no` once it was turned down. Nothing for one that waits, went wrong, ran out or was put away. */
export function verdict(c: Pick<Card, 'source' | 'state' | 'result' | 'test'>): 'yes' | 'no' | null {
  // Cards from before every bot had a chat name Hermes here.
  const said = (c.result ?? '').replace(/^Hermes (?=had already stopped|already has)/, 'It ').replace(/^Asked Hermes to try/, 'Asked to try');
  if (c.test) return c.state !== 'done' ? null : /^Test worked: (Reject|Skip|Deny|Do not|Not useful)/.test(said) ? 'no' : /^Test worked: None of these\b/.test(said) ? null : 'yes';
  if ((c.state === 'done' || c.state === 'closed') && NO[c.source]?.includes(said)) return 'no';
  if (c.state === 'done') return NEITHER[c.source]?.includes(said) ? null : 'yes';
  // On its way: it only says so after the yes has arrived. Before that there are no words yet.
  if (c.state === 'working') return said ? 'yes' : null;
  return c.state === 'closed' && c.source === 'question' && ANSWERED.includes(said) ? 'yes' : null;
}
