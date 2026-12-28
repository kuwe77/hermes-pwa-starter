import { holding } from './draft.ts';

/** The app itself, kept on the phone by public/sw.js so it opens without waiting for the computer. */
const REFS = 'script[src^="/assets/"], link[rel="stylesheet"][href^="/assets/"]';
/** Which build this page is. The computer reads the same names out of the page it hands out. Taken at the start: later on, parts loaded on demand add their own. */
export const MINE = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' ? [...document.querySelectorAll(REFS)].map((n) => n.getAttribute('src') ?? n.getAttribute('href')).join() : '';
/** Fetches the newest build in full, so the next start is that one and needs nothing else. */
export async function fetchShell(): Promise<boolean> {
  try {
    const name = typeof caches === 'undefined' ? undefined : (await caches.keys()).findLast((k) => k.startsWith('shell-')); if (!name) return false;
    const c = await caches.open(name); const r = await fetch('/', { cache: 'no-store' }); if (!r.ok) return false; const html = await r.clone().text();
    await Promise.all([...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g))].map(async (u) => { if (await c.match(u)) return; const a = await fetch(u); if (!a.ok || a.headers.get('content-type')?.includes('text/html')) throw new Error(u); await c.put(u, a); })); await c.put('/', r); return true;
  } catch { return false; }
}
const packs = new Set<() => void>(); export const beforeRestart = (f: () => void) => { packs.add(f); };
/** The page starts again, with what lives only in it packed first. */
export function restart() { for (const f of packs) try { f(); } catch { /* the page still has to start */ } location.reload(); }
/** While a voice note is being recorded the page stays as it is. */
let held = 0;
export function hold(): () => void { held++; let on = true; return () => { if (on) held--; on = false; }; }
/** Nothing is typed, open or on its way, so the page can start again without taking anything from them. */
export const settled = () => !(held || holding() || location.pathname.startsWith('/call/') || document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select'));
/** Right after opening, with nothing typed or open, the new build can take over by itself. Once per build, so a page that keeps coming back old cannot go round in circles. */
export async function moveTo(build: string): Promise<boolean> {
  const got = await fetchShell(); if (!got || performance.now() > 15_000 || !settled()) return false;
  try { if (sessionStorage.getItem('moved') === build) return false; sessionStorage.setItem('moved', build); } catch { return false; }
  restart(); return true;
}
