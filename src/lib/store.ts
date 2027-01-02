import { create } from 'zustand';
import type { Card, HookEvent, LinkState, LiveEvent, LiveTurn, Me, Message, TimelineItem, TimelinePage, Topic } from '../../shared/types.ts';
import { holds } from '../../shared/pa.ts';
import { api } from './api.ts';
import { followLock, isShut } from './lock.ts';
import { forgetQuotes } from './draft.ts';
import { clearAlerts } from './push.ts';
import { keepPage, keepStart, openShelf, pageOf, pathOf, readPage, readRest, readStart, wipeShelf } from './shelf.ts';
import { MINE, moveTo } from './shell.ts';
import { calm } from './slide.ts';

/** `tail`: the newest moment a loaded page reached. Things pushed in live after it may have a gap before them. `stale`: drawn from this phone, and the computer has not answered yet. */
export interface Feed { items: TimelineItem[]; before: number | null; loaded: boolean; error: string | null; tail?: number; stale?: boolean }
interface State {
  me: Me | null; signedOut: boolean; link: LinkState | 'offline'; topics: Topic[] | null; feeds: Record<string, Feed>; turns: Record<string, LiveTurn>;
  open: Card[] | null; events: HookEvent[]; toasts: { id: number; text: string; bad?: boolean }[]; pulses: Record<string, number>; cronTick: number; botTick: number; synced: number; newBuild: boolean; /** The chats page says that there is an update. */ homeBar: boolean;
}
export const useApp = create<State>(() => ({ me: null, signedOut: false, link: 'connecting', topics: null, feeds: {}, turns: {}, open: null, events: [], toasts: [], pulses: {}, cronTick: 0, botTick: 0, synced: 0, newBuild: false, homeBar: false }));
const set = useApp.setState, get = useApp.getState;

let tid = 0;
export function toast(text: string, bad = false) { const id = ++tid; set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-2), { id, text, bad }] })); setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), bad ? 6000 : 3000); }
export async function attempt<T>(p: Promise<T>, ok?: string): Promise<T | null> { try { const r = await p; if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message, true); return null; } }

const enc = encodeURIComponent;
const byTime = (items: TimelineItem[]) => items.sort((a, b) => a.at - b.at);
// ---- messages that have not reached the computer ---------------------------------
// Kept on the phone from the moment they press Send, so neither a reload nor closing the app can lose the words.
let spare: Message[] = []; const flying = new Set<string>();
const unsent = (): Message[] => { try { return JSON.parse(localStorage.getItem('unsent') ?? '[]'); } catch { return spare; } };
function keepUnsent(fn: (all: Message[]) => Message[]) { spare = fn(unsent()); try { localStorage.setItem('unsent', JSON.stringify(spare)); } catch {} }
const words = (t: string) => t.replace(/@file:\S+/g, '').replace(/\s+/g, ' ').trim();
const carries = (m: Message, clientId: string) => m.clientId === clientId || !!m.also?.includes(clientId);
/** What is still only on this phone for a topic, given the newest page from the computer. */
function waiting(topicId: string, page: TimelineItem[]): TimelineItem[] {
  const have = new Set(page.map(key));
  const there = (m: Message) => have.has(m.id) || have.has(`n:${m.clientId}`) || page.some((i) => i.type === 'message' && carries(i.message, m.clientId!)) || (!!words(m.text) && page.some((i) => i.type === 'message' && i.message.role === 'you' && i.message.id.startsWith('m:') && i.at >= m.at - 5000 && words(i.message.text) === words(m.text)));
  const mine = unsent().filter((m) => m.topicId === topicId); const done = new Set(mine.filter((m) => !flying.has(m.clientId!) && there(m)).map((m) => m.id));
  if (done.size) keepUnsent((all) => all.filter((m) => !done.has(m.id)));
  return mine.filter((m) => !done.has(m.id) && !have.has(m.id) && !page.some((i) => i.type === 'message' && carries(i.message, m.clientId!))).map((m) => ({ type: 'message', at: m.at, message: { ...m, delivery: flying.has(m.clientId!) ? 'sending' : 'failed' } }));
}
const dropping = new Set<string>();
/** One that waits on the computer goes out unless it is really taken back there. */
export async function dropHeld(topicId: string, clientId: string) {
  if (dropping.has(clientId)) return; dropping.add(clientId);
  try {
    const r = await api<{ ok: boolean }>(`/api/scheduled/${enc(clientId)}`, { method: 'DELETE' }); dropUnsent(topicId, clientId, false); if (r.ok) return;
    // Gone from there: sent by now, or taken back by an earlier try.
    await loadFeed(topicId); if (get().feeds[topicId]?.items.some((i) => i.type === 'message' && carries(i.message, clientId))) toast('It has already gone out', true);
  } catch { toast('Could not remove it, so it may still go out', true); } finally { dropping.delete(clientId); }
}
/** Lets go of a message that did not go out. */
export function dropUnsent(topicId: string, clientId: string, tell = true) {
  keepUnsent((all) => all.filter((m) => m.clientId !== clientId));
  set((s) => { const f = s.feeds[topicId]; return f ? { feeds: { ...s.feeds, [topicId]: { ...f, items: f.items.filter((i) => key(i) !== `s:${clientId}`) } } } : {}; });
  const p = pageOf(topicId); if (p) keepPage(topicId, { ...p, items: p.items.filter((i) => key(i) !== `s:${clientId}`) });
  if (tell) void api(`/api/scheduled/${enc(clientId)}`, { method: 'DELETE' }).catch(() => {});
}

/** Puts the newest page of a chat in place, whether it came from the computer or was kept on this phone. */
function settle(id: string, p: TimelinePage, stale: boolean) {
  set((s) => {
    const cur = s.feeds[id];
    // Keep pages already scrolled back to, but only when this page reaches down to them. Otherwise the stretch between would be lost for good.
    const floor = p.items[0]?.at ?? 0; const joined = !!cur?.loaded && !!p.before && floor <= (cur.tail ?? 0);
    const phone = new Set(unsent().map((m) => m.id)); const now = [...p.items, ...waiting(id, p.items)]; const has = new Set(now.map(key));
    // Up there, a message of theirs has either reached the history by now or really failed.
    const old = (i: TimelineItem) => i.at < floor && !has.has(key(i)) && (!key(i).startsWith('s:') || (i.type === 'message' && i.message.delivery === 'failed' && !phone.has(key(i))));
    // What was kept on the phone is not carried over: a question in it may have been answered since.
    const kept = joined && !cur!.stale ? cur!.items.filter(old) : [];
    return { feeds: { ...s.feeds, [id]: { items: byTime([...kept, ...now]), before: kept.length ? cur!.before : p.before, loaded: true, error: null, tail: p.items.at(-1)?.at ?? 0, stale } } };
  });
}
/** What this phone already has of a chat, at once. */
export function openFeed(id: string) { const p = pageOf(id); if (p && !get().feeds[id]?.loaded) settle(id, p, true); }
const answered = new Map<string, number>(); /** Goes up on sign out, so nothing asked for before it is kept after it. */ let era = 0;
export async function loadFeed(id: string, older = false) {
  const f = get().feeds[id];
  if (older && (!f?.before)) return;
  const mine = era;
  // An alert may have brought newer words to the phone than this page knows of.
  if (!older) { const n = answered.get(id) ?? 0; openFeed(id); void readPage(id).then(async (p) => { await calm(); const cur = get().feeds[id]; if (p && mine === era && n === (answered.get(id) ?? 0) && (!cur?.loaded || (p.items.at(-1)?.at ?? 0) > (cur.tail ?? 0))) settle(id, p, true); }); }
  try {
    const p = await api<TimelinePage>(`${pathOf(id)}${older ? `?before=${f!.before}` : ''}`); await calm(); if (mine !== era) return;
    if (!older) { answered.set(id, (answered.get(id) ?? 0) + 1); keepPage(id, p); settle(id, p, false); return; }
    set((s) => {
      const cur = s.feeds[id];
      // The newest page was reloaded meanwhile and starts somewhere else, so this one no longer joins on.
      if (!cur || cur.before !== f!.before) return {};
      const have = new Set(cur.items.map(key)); return { feeds: { ...s.feeds, [id]: { ...cur, items: byTime([...p.items.filter((i) => !have.has(key(i))), ...cur.items]), before: p.before } } };
    });
  } catch (e) { if (mine === era) set((s) => ({ feeds: { ...s.feeds, [id]: { ...(s.feeds[id] ?? { items: [], before: null, loaded: false }), error: (e as Error).message } } })); }
}
/** Chats with something new are fetched while they are still looking at the list, so the one they tap is already here. */
let warming: ReturnType<typeof setTimeout> | undefined; const warmed = new Map<string, number>(); let busy = false;
function warmSoon() { clearTimeout(warming); warming = setTimeout(() => void warmFeeds(), 1500); (warming as { unref?: () => void }).unref?.(); }
async function warmFeeds() {
  if (busy || document.visibilityState !== 'visible') return; busy = true; const mine = era;
  const want = (get().topics ?? []).filter((t) => t.last && !get().feeds[t.id]?.loaded && t.last.at > Math.max(pageOf(t.id)?.items.at(-1)?.at ?? 0, warmed.get(t.id) ?? 0)).sort((a, b) => b.last!.at - a.last!.at).slice(0, 8);
  for (const t of want) { const p = await api<TimelinePage>(pathOf(t.id)).catch(() => null); if (!p || !get().me || mine !== era) break; warmed.set(t.id, t.last!.at); keepPage(t.id, p); }
  busy = false;
}

/** Before anything is drawn: what they saw last time. The chat they are opening comes first, the others follow once it is on screen. */
export async function restore(topicId: string | null) {
  const [start] = await Promise.all([readStart(), topicId ? readPage(topicId) : null]);
  if (start?.me && !get().me && !get().signedOut) set({ me: start.me, topics: get().topics ?? start.topics });
  setTimeout(() => void readRest(), 600);
}
/** The computer has said they are signed in: from now on things may be kept. */
export function signedIn(me: Me) { openShelf(); followLock(me.lock); set({ me, signedOut: false }); }
export function forgetPhone() { era++; last = 0; /* The next sign in starts from nothing, not from where this one stopped. */ warmed.clear(); set({ feeds: {}, turns: {}, topics: null, open: null, synced: 0 }); forgetQuotes(); void wipeShelf(); }
let saving: ReturnType<typeof setTimeout> | undefined;
useApp.subscribe((s, was) => { if (!s.me || !s.synced || (s.me === was.me && s.topics === was.topics)) return; clearTimeout(saving); saving = setTimeout(() => { const n = get(); if (n.me && n.synced) keepStart({ me: n.me, topics: n.topics }); }, 800); (saving as { unref?: () => void }).unref?.(); });
export const key = (i: TimelineItem) => (i.type === 'card' ? i.card.id : i.type === 'event' ? i.event.id : i.message.id);
const told = new Map<string, number>();
export async function loadTurn(id: string) {
  const at = told.get(id); const t = await api<LiveTurn>(`/api/topics/${enc(id)}/turn`).catch(() => null);
  // A live turn frame that landed while this was on its way is newer than what it carries.
  if (t && told.get(id) === at) set((s) => { const cur = s.turns[id]?.draft; return { turns: { ...s.turns, [id]: t.state !== 'idle' && cur?.startsWith(t.draft) ? { ...t, draft: cur } : t } }; });
}

export async function send(topicId: string, text: string, opt: { fileIds?: string[]; media?: Message['media']; via?: 'app' | 'voice'; sendAt?: number | null; clientId?: string; re?: Message['re'] | null } = {}) {
  const clientId = opt.clientId ?? crypto.randomUUID();
  if (!opt.sendAt) {
    const m: Message = { id: `s:${clientId}`, clientId, topicId, role: 'you', text, at: Date.now(), media: opt.media ?? [], ...(opt.re ? { re: opt.re } : {}), via: opt.via ?? 'app', delivery: 'sending' };
    flying.add(clientId); keepUnsent((all) => [...all.filter((x) => x.id !== m.id), m]);
    set((s) => { const f = s.feeds[topicId] ?? { items: [], before: null, loaded: false, error: null }; return { feeds: { ...s.feeds, [topicId]: { ...f, items: [...f.items.filter((i) => key(i) !== m.id), { type: 'message', at: m.at, message: m }] } } }; });
  }
  try {
    const r = await api(`/api/topics/${enc(topicId)}/send`, { json: { text, clientId, fileIds: opt.fileIds ?? [], via: opt.via, sendAt: opt.sendAt ?? null, ...(opt.re ? { re: opt.re } : {}) } });
    flying.delete(clientId); keepUnsent((all) => all.filter((m) => m.clientId !== clientId));
    if (r.state === 'scheduled') toast('Scheduled'); else patchSent(topicId, clientId, r.state === 'held' ? 'held' : 'queued');
    return true;
  } catch (e) { flying.delete(clientId); patchSent(topicId, clientId, 'failed'); toast((e as Error).message, true); return false; }
}
function patchSent(topicId: string, clientId: string, delivery: Message['delivery']) { set((s) => { const f = s.feeds[topicId]; if (!f) return {}; return { feeds: { ...s.feeds, [topicId]: { ...f, items: f.items.map((i) => (i.type === 'message' && key(i) === `s:${clientId}` ? { ...i, message: { ...i.message, delivery } } : i)) } } }; }); }

const openNow = (c: Card) => c.needsYou && ['open', 'late', 'failed'].includes(c.state) && !(c.snoozedUntil && c.snoozedUntil > Date.now());
/** Puts one thing into a loaded topic, or replaces it where it stands. */
function place(s: State, topicId: string | null, item: TimelineItem): Partial<State> {
  const f = topicId ? s.feeds[topicId] : undefined;
  if (!f?.loaded) return {};
  const k = key(item); const has = f.items.some((i) => key(i) === k);
  return { feeds: { ...s.feeds, [topicId!]: { ...f, items: has ? f.items.map((i) => (key(i) === k ? { ...item, at: i.at } : i)) : byTime([...f.items, item]) } } };
}
export function putCard(card: Card) {
  set((s) => ({ open: s.open ? [...(openNow(card) || (card.needsYou && ['working', 'unknown'].includes(card.state)) ? [card] : []), ...s.open.filter((c) => c.id !== card.id)].sort((a, b) => b.createdAt - a.createdAt) : s.open, ...place(s, card.topicId, { type: 'card', at: card.createdAt, card }) }));
  badge();
}
/** Something came back or went away without a card frame, such as the end of a snooze. */
let counting = false;
async function recount(n: number) {
  if (counting || !get().open || get().open!.filter(openNow).length === n) return;
  counting = true; const open = await api<Card[]>('/api/cards/open').catch(() => null); counting = false;
  if (open) { set((s) => ({ open: [...open, ...(s.open ?? []).filter((c) => !openNow(c) && !open.some((x) => x.id === c.id))].sort((a, b) => b.createdAt - a.createdAt) })); badge(); }
}
/** For a page that needs what is waiting when the first try at it failed. Throws, so the page can say so. */
export async function askOpen() { const open = await api<Card[]>('/api/cards/open'); set({ open }); badge(); }
let tidy: ReturnType<typeof setTimeout> | undefined;
export function badge() {
  const n = get().open?.filter((c) => openNow(c) && holds(c)).length ?? 0; const nav = navigator as any; try { n ? nav.setAppBadge?.(n) : nav.clearAppBadge?.(); } catch {}
  // iOS leaves the alert of an answered card on the lock screen. A moment's wait lets a burst of cards land first.
  clearTimeout(tidy); if (get().open) tidy = setTimeout(() => void clearAlerts(get().open!.filter(openNow).map((c) => c.id)), 1000);
}

function pulse(id: string) { set((s) => ({ pulses: { ...s.pulses, [id]: (s.pulses[id] ?? 0) + 1 } })); }
const listeners = new Set<(e: LiveEvent) => void>();
export const onLive = (fn: (e: LiveEvent) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function apply(e: LiveEvent) {
  listeners.forEach((f) => f(e));
  switch (e.type) {
    case 'hello': set({ link: e.link }); if (e.build === MINE) set({ newBuild: false }); // an update that was taken back
      if (MINE && e.build !== MINE && e.build !== 'dev') void moveTo(e.build).then((gone) => { if (!gone) set({ newBuild: true }); }); if (!(e as any).replayed) void resync(); break;
    case 'link': set({ link: e.link }); break;
    case 'topics': set({ topics: e.topics }); warmSoon(); break;
    case 'turn': told.set(e.turn.topicId, (told.get(e.turn.topicId) ?? 0) + 1); set((s) => ({ turns: { ...s.turns, [e.turn.topicId]: e.turn } })); break;
    case 'delta': set((s) => { const t = s.turns[e.topicId] ?? { topicId: e.topicId, state: 'working', startedAt: Date.now(), draft: '', steps: [], note: null }; return { turns: { ...s.turns, [e.topicId]: { ...t, draft: t.draft + e.text } } }; }); break;
    case 'step': pulse(e.topicId); set((s) => { const t = s.turns[e.topicId]; if (!t) return {}; const has = t.steps.some((x) => x.id === e.step.id); return { turns: { ...s.turns, [e.topicId]: { ...t, steps: has ? t.steps.map((x) => (x.id === e.step.id ? e.step : x)) : [...t.steps, e.step] } } }; }); break;
    case 'refresh': if (get().feeds[e.topicId]?.loaded) void loadFeed(e.topicId); break;
    case 'card': putCard(e.card); break;
    case 'badge': void recount(e.open); break;
    case 'event': set((s) => ({ ...place(s, e.event.topicId, { type: 'event', at: e.event.at, event: e.event }), events: [e.event, ...s.events.filter((x) => x.id !== e.event.id)].slice(0, 200) })); break;
    case 'cron': set((s) => ({ cronTick: s.cronTick + 1 })); break;
    case 'settings': set((s) => (s.me ? { me: { ...s.me, settings: e.settings } } : {})); break;
    case 'update': set((s) => (s.me ? { me: { ...s.me, update: e.version } } : {})); break;
    default: break;
  }
}
export async function resync() {
  // The chat on screen and the list go first. What waits on them is the biggest answer of all and only fills in the counts.
  for (const id of Object.keys(get().feeds)) if (get().feeds[id].loaded) { void loadFeed(id); void loadTurn(id); }
  const [topics, me] = await Promise.all([api<Topic[]>('/api/topics').catch(() => null), api<Me>('/api/me').catch(() => null)]);
  set((s) => ({ topics: topics ?? s.topics, me: s.me && me ? { ...s.me, settings: me.settings, version: me.version, update: me.update } : s.me, synced: s.synced + 1 }));
  const open = await api<Card[]>('/api/cards/open').catch(() => null); if (open) set({ open }); badge(); warmSoon();
}
let es: EventSource | null = null; let last = 0; let beat = 0;
export function connect() {
  if (isShut()) return; es?.close(); beat = Date.now();
  es = new EventSource(`/api/live${last ? `?from=${last}` : ''}`);
  es.onmessage = (m) => { beat = Date.now(); last = Number(m.lastEventId) || last; apply(JSON.parse(m.data)); };
  es.addEventListener('ping', () => { beat = Date.now(); });
  es.onerror = () => { if (es?.readyState === EventSource.CLOSED) { set({ link: 'offline' }); setTimeout(connect, 3000); } else if (Date.now() - beat > 8000) set({ link: 'offline' }); };
}
export function disconnect() { es?.close(); es = null; }
/** iOS freezes the socket in the background without telling the page, so waking always checks. */
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && es && Date.now() - beat > 25_000) connect(); });
setInterval(() => { if (es && document.visibilityState === 'visible' && Date.now() - beat > 50_000) connect(); }, 10_000);
addEventListener('online', () => es && connect());
/** A page kept in the back-forward cache would otherwise hold one of the browser's few connections open. */
let parked = false;
addEventListener('pagehide', () => { if (es) { parked = true; disconnect(); } });
addEventListener('pageshow', (e) => { if (e.persisted && parked) { parked = false; connect(); } });
