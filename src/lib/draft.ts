import { create } from 'zustand';
import type { MediaItem } from '../../shared/types.ts';
import type { Re } from '../../shared/reply.ts';

export interface Att { id: string; name: string; url?: string; item?: MediaItem }
/** `notes` are finished recordings that are not text yet, oldest first. `voiced` marks words that were spoken. */
export interface Draft { text: string; atts: Att[]; notes: Blob[]; busy: string; voiced: boolean; /** The message they are answering. */ re: Re | null }
/** What is waiting in each topic's composer. It lives outside the screen, so an upload or a voice note can finish after they have moved to another topic. */
export const useDrafts = create<Record<string, Draft>>(() => ({}));
const saved = (id: string) => localStorage.getItem(`draft:${id}`) ?? '';
const savedRe = (id: string): Re | null => { try { return JSON.parse(localStorage.getItem(`re:${id}`) ?? 'null'); } catch { return null; } };
const blank = (id: string): Draft => ({ text: saved(id), atts: [], notes: [], busy: '', voiced: false, re: savedRe(id) });
export const draft = (id: string): Draft => useDrafts.getState()[id] ?? blank(id);
export function edit(id: string, p: Partial<Draft> | ((d: Draft) => Partial<Draft>)) {
  const d = draft(id); const n = { ...d, ...(typeof p === 'function' ? p(d) : p) }; useDrafts.setState({ [id]: n });
  if (n.re !== d.re) { if (n.re) localStorage.setItem(`re:${id}`, JSON.stringify(n.re)); else localStorage.removeItem(`re:${id}`); }
  if (n.text !== saved(id)) { if (n.text) localStorage.setItem(`draft:${id}`, n.text); else localStorage.removeItem(`draft:${id}`); }
}
/** Signing out takes the quoted words along, and the name of a copied video: they are part of a chat. */
export function forgetQuotes() { localStorage.removeItem('copied'); for (const k of Object.keys(localStorage)) if (k.startsWith('re:')) localStorage.removeItem(k); useDrafts.setState((s) => Object.fromEntries(Object.entries(s).map(([k, d]) => [k, { ...d, re: null }]))); }
/** Something in a composer that a reload would lose. Typed words are safe. */
export const holding = () => Object.values(useDrafts.getState()).some((d) => d.atts.length || d.notes.length || d.busy);
export const useDraft = (id: string): Draft => useDrafts((s) => s[id]) ?? blank(id);
/** Something sent from the composer did not go: give it back, ahead of anything typed since. */
export const putBack = (id: string, was: Partial<Draft>) => edit(id, (d) => ({ text: [was.text, d.text].filter(Boolean).join('\n'), atts: [...(was.atts ?? []), ...d.atts], voiced: d.voiced || !!was.voiced, re: d.re ?? was.re ?? null }));
/** Words from a voice note go after what is already typed. */
export const addWords = (id: string, words: string, voiced = false) => edit(id, (d) => ({ text: d.text ? `${d.text}${/\s$/.test(d.text) ? '' : ' '}${words}` : words, voiced: d.voiced || voiced }));

export const MAX_FILES = 10;
export const fit = <T,>(have: number, files: T[]) => { const take = files.slice(0, Math.max(0, MAX_FILES - have)); return { take, left: files.length - take.length }; };
