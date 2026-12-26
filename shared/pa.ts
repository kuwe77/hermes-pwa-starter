import type { Timing } from './timing.ts';

/** The PA: Hermes looks through what its owner chose, a few times a day, and suggests. Nothing happens before they tap it. */
export const WATCH = [
  { id: 'email', name: 'Email', says: 'Messages that wait for your answer', words: 'my email' },
  { id: 'calendar', name: 'Calendar', says: 'Clashes, and things to prepare', words: 'my calendar' },
  { id: 'tasks', name: 'Tasks', says: 'Reminders and things with a date', words: 'my tasks and reminders' },
  { id: 'chats', name: 'Chats', says: 'What you said you would do', words: 'my chats' },
  { id: 'code', name: 'Code projects', says: 'Failed builds, and requests waiting for you', words: 'my code projects' },
  { id: 'web', name: 'Websites', says: 'Whether they are up, and what changed', words: 'my websites' },
] as const;
export type Watch = (typeof WATCH)[number]['id'];
export interface PaSetup { watch: Watch[]; /** Host names, such as `example.com`. A look opens no other website. */ sites: string[]; /** Anything else, in their own words. */ more: string; /** Null: its job in Hermes has a schedule of its own making, which `schedule` shows. */ timing: Timing | null }
export interface PaPast { id: string; title: string; at: number; /** In one word how it ended. `aside`: put away, or already done. */ end: 'done' | 'doing' | 'failed' | 'unsure' | 'no' | 'never' | 'aside' | 'gone'; says: string }
export interface PaPage {
  on: boolean; setup: PaSetup;
  /** When it looks, in words. */
  schedule: string;
  /** The chat its orders and answers are in. */
  topicId: string | null;
  /** What keeps it from working, in words, and whether `Turn on` again puts it right. */
  trouble: { text: string; again: boolean } | null;
  looking: boolean; lastAt: number | null; nextAt: number | null;
  blind: { id: Watch; why: string }[];
  past: PaPast[];
}

/** "https://Shop.example.com/page, example.org" becomes the host names in it. What is not one comes back in `bad`. */
export function readSites(text: string): { sites: string[]; bad: string[] } {
  const sites = new Set<string>(); const bad: string[] = [];
  for (const w of text.split(/[\s,;]+/).filter(Boolean)) {
    const h = w.toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
    if (/^(?=.{4,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z][a-z\d-]{0,61}[a-z\d]$/.test(h)) sites.add(h); else bad.push(w);
  }
  return { sites: [...sites], bad };
}
/** Suggestions wait on their own page. Everything else that waits is counted under Needs you and on the app's icon. */
export const holds = (c: { source: string }) => c.source !== 'pa';
