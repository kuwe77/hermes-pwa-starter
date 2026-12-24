import type { Me, TimelinePage, Topic } from '../../shared/types.ts';

/** The newest page of each chat and the list of chats, kept on this phone so the app can draw before the computer has answered. The alert worker (public/sw.js) puts pages in the same place. Emptied on sign out. */
const NAME = 'chats-v1'; const START = '/start'; const OLD = 21 * 864e5;
export interface Start { me: Me; topics: Topic[] | null }
const pages = new Map<string, TimelinePage>(); let open = false;
export const pathOf = (id: string) => `/api/topics/${encodeURIComponent(id)}/timeline`;
const can = () => typeof caches !== 'undefined';
async function write(at: string, data: unknown) { if (!open || !can()) return; try { const c = await caches.open(NAME); if (open) await c.put(at, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })); } catch { /* full, or private browsing: the app only opens slower */ } }
async function read<T>(at: string): Promise<T | null> { try { if (!can() || !(await caches.has(NAME))) return null; const r = await (await caches.open(NAME)).match(at); return r ? ((await r.json()) as T) : null; } catch { return null; } }

/** Nothing is written until the computer has said they are signed in. */
export function openShelf() { open = true; }
export const pageOf = (id: string) => pages.get(id) ?? null;
export function keepPage(id: string, p: TimelinePage) { if (!open) return; pages.set(id, p); void write(pathOf(id), p); }
export const keepStart = (s: Start) => void write(START, s);
export const readStart = () => read<Start>(START);
/** What is on the phone now, which can be newer than what this page has seen: an alert brings its chat along. */
export async function readPage(id: string) { const p = await read<TimelinePage>(pathOf(id)); if (p) pages.set(id, p); return p; }
/** The rest of the chats, once the first one is on screen. */
export async function readRest() {
  try {
    if (!can() || !(await caches.has(NAME))) return; const c = await caches.open(NAME);
    for (const k of await c.keys()) { const m = /^\/api\/topics\/([^/]+)\/timeline$/.exec(new URL(k.url).pathname); if (!m) continue; const id = decodeURIComponent(m[1]); if (pages.has(id)) continue; const p = (await (await c.match(k))?.json()) as TimelinePage | undefined; if (!p) continue; if ((p.items.at(-1)?.at ?? 0) < Date.now() - OLD) await c.delete(k); else if (!pages.has(id)) pages.set(id, p); }
  } catch { /* as above */ }
}
export async function wipeShelf() { open = false; pages.clear(); if (can()) await caches.delete(NAME).catch(() => false); }
