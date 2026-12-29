import { create } from 'zustand';
import type { Category, LiveTurn, Topic } from '../../shared/types.ts';
import { api } from './api.ts';
import { go } from './router.ts';
import { toast, useApp } from './store.ts';

const E = encodeURIComponent; const LAST = 'chat-category';
/** What belongs on the list of chats: everything that was not archived or taken off it. */
export const listed = (topics: Topic[] | null) => topics?.filter((t) => !t.away) ?? null;
/** Who answers in a chat. */
export const whoIn = (t?: Pick<Topic, 'kind' | 'name'>) => (t?.kind === 'group' ? 'the group' : t?.kind === 'bot' ? t.name : 'Hermes');
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Who in a group is doing what right now. */
export const doing = (g: LiveTurn['group']) => { const w = g?.who ?? []; return !w.length ? null : w.length === 1 ? (w[0].doing ? `${w[0].name}: ${w[0].doing}` : `${w[0].name} is thinking`) : `${w.slice(0, -1).map((x) => x.name).join(', ')} and ${w.at(-1)!.name} are thinking`; };
/** Hermes itself and the PA page are always there. */
export const stays = (t: Topic) => t.kind === 'dm' || t.kind === 'pa';

const useOpen = create<{ id: string }>(() => ({ id: (() => { try { return localStorage.getItem(LAST) ?? ''; } catch { return ''; } })() }));
export const openCat = (id: string) => { useOpen.setState({ id }); try { id ? localStorage.setItem(LAST, id) : localStorage.removeItem(LAST); } catch {} };
const NO_CATS: Category[] = [];
/** The categories, and the one the list shows now. Each device keeps its own place; the categories themselves are the same everywhere. */
export function useCats() {
  const cats = useApp((s) => s.me?.settings.categories) ?? NO_CATS; const id = useOpen((s) => s.id); const topics = useApp((s) => s.topics); const now = cats.find((c) => c.id === id) ?? null;
  /** Chats in it with something new. A muted one does not call for anyone. */
  const fresh = (c: string) => topics?.filter((t) => t.category === c && !t.away && !t.muted && t.unread > 0).length ?? 0;
  return { cats, now, fresh };
}
export const inCat = (all: Topic[], cat: Category | null) => (cat ? all.filter((t) => t.category === cat.id) : all);

/** What is changed shows at once; the list from the computer follows. */
const put = (id: string, p: Partial<Topic>) => useApp.setState((s) => ({ topics: s.topics?.map((t) => (t.id === id ? { ...t, ...p } : t)) ?? null }));
export async function change(id: string, p: { pinned?: boolean; muted?: boolean; name?: string; archived?: boolean; unread?: boolean; category?: string | null }, ok?: string) {
  const was = useApp.getState().topics?.find((t) => t.id === id); const { archived, unread, ...plain } = p;
  put(id, { ...plain, ...(archived !== undefined ? { away: archived ? 'archived' : null } : {}), ...(unread !== undefined ? { unread: unread ? Math.max(1, was?.unread ?? 0) : 0 } : {}) } as Partial<Topic>);
  try { await api(`/api/topics/${E(id)}`, { method: 'PATCH', json: p }); if (ok) toast(ok); return true; } catch (e) { if (was) put(id, was); toast((e as Error).message, true); return false; }
}
/** Nobody should be left looking at a chat that is not there. */
export const leaveChat = (id: string) => { if (location.pathname === `/t/${E(id)}`) go('/', true); };

export type Part = 'menu' | 'category' | 'rename' | 'delete';
/** `at`: where the mouse was, or the button that was pressed. Without it the menu comes up from the bottom. */
export type Asked = { chat: string; part: Part; at?: Spot } | { cat: string; at?: Spot };
export interface Spot { x: number; y: number; /** Opens from the right edge of a button. */ right?: boolean }
export const useAsked = create<{ now: Asked | null; n: number }>(() => ({ now: null, n: 0 }));
export const ask = (now: Asked | null) => useAsked.setState((s) => ({ now, n: s.n + 1 }));
/** To a chat that was made a moment ago, which the list on this device may not have yet. */
export async function stepInto(id: string) { const topics = await api<Topic[]>('/api/topics').catch(() => null); if (topics) useApp.setState({ topics }); go(`/t/${E(id)}`); }
