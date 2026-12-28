import { useEffect } from 'react';
import { create } from 'zustand';
import type { Step, UpdatePage } from '../../shared/update.ts';
import { api } from './api.ts';
import { fetchShell, restart, settled } from './shell.ts';
import { attempt, useApp } from './store.ts';

/** One update for the whole page: the button on the chats page and the Update page show the same one. */
interface State { data: UpdatePage | null; error: string | null; /** Something was pressed and is not answered yet. */ busy: boolean; /** For how long the app has not answered, in ms. */ away: number; /** Somebody is looking at it. */ seen: boolean }
export const useUpdateState = create<State>(() => ({ data: null, error: null, busy: false, away: 0, seen: false }));
const set = useUpdateState.setState, get = useUpdateState.getState;
export const LONG = 4 * 60_000;
export const running = (d: UpdatePage | null) => (d?.run?.state === 'running' ? d.run : null);

let asked = 0; let watching = 0; let since = 0; let timer: ReturnType<typeof setTimeout> | undefined;
/** Seen running from this page, which is therefore the old one when it ends. */ let ran = false;
/** An answer to an older question never takes the place of a newer one. */
async function ask(): Promise<void> {
  const mine = ++asked;
  try { const data = await api<UpdatePage>('/api/update', { signal: AbortSignal.timeout(10_000) }); if (mine === asked) took(data); }
  catch (e) { if (mine !== asked) return; if (running(get().data)) { since ||= Date.now(); set({ away: Date.now() - since + 1 }); if (watching && !ran) { ran = true; step(2000); } } else set({ error: (e as Error).message }); }
}
function took(data: UpdatePage) {
  since = 0; set({ data, error: null, away: 0 }); const run = data.run;
  if (run?.state === 'running') { if (watching && !ran) { ran = true; step(1000); } return; }
  const ended = ran; ran = false; if (ended && run?.state === 'done') void takeOver(run.to);
}
/** Followed until it ends. While the app is away the questions fail, and that is part of it. */
function step(ms: number) { clearTimeout(timer); timer = setTimeout(async () => { await ask(); if (watching && ran) step(2000); }, ms); }
/** The new page takes the place of this one, unless they are in the middle of something. Then it says so, and they open it. */
async function takeOver(to: string) {
  await fetchShell(); if (!settled() || [...document.querySelectorAll('textarea')].some((a) => a.value.trim())) return useApp.setState({ newBuild: true });
  try { sessionStorage.setItem('updated', to); } catch { /* then it is not said */ } restart();
}
/** The version this page was just updated to. Said once. */
export function updatedTo(): string | null { try { const v = sessionStorage.getItem('updated'); sessionStorage.removeItem('updated'); return v; } catch { return null; } }

export const reload = () => ask();
/** Presses one of the buttons. */
export async function act(path: string, json?: object) {
  set({ busy: true }); asked++; const data = await attempt(api<UpdatePage>(path, { method: 'POST', json })); set({ busy: false }); if (data) { asked++; took(data); } else await ask();
}
export function forgetUpdate() { asked++; ran = false; since = 0; clearTimeout(timer); set({ data: null, error: null, busy: false, away: 0 }); }

/** What is known about updates, kept up to date while `on`. */
export function useUpdate(on: boolean): State {
  const s = useUpdateState(); const synced = useApp((x) => x.synced); const next = useApp((x) => x.me?.update);
  useEffect(() => { if (!on) return; watching++; set({ seen: true }); return () => { if (--watching) return; ran = false; since = 0; clearTimeout(timer); set({ seen: false, away: 0 }); }; }, [on]);
  useEffect(() => { if (on) void ask(); }, [on, synced, next]);
  return s;
}

const SWAPS: Step[] = ['switch', 'back'];
/** How far it is, for the bar, and what it is doing, in the short words of the button and the longer ones of the page. */
const DOES: Record<Step, [at: number, short: string, says: string]> = {
  get: [1, 'Getting it', 'Getting the new version'], try: [2, 'Trying it out first', 'Building it and trying it out beside the app'],
  switch: [3, 'Putting it in place', 'Putting it in place. The app is away for a moment.'], back: [3, 'Putting the old one back', 'It did not run, so the old version is being put back'],
};
export function progress(step: Step, away: number, offline: boolean): { at: number; short: string; says: string } {
  const [at, short, says] = DOES[step];
  if (away > LONG) return { at, short: 'It has not come back yet', says: 'The app has not come back yet. Is your computer on, and Tailscale connected? If so, ask Hermes in Telegram to look at .hermes-pwa/logs/update.log in your home folder.' };
  if (!away && !offline) return { at, short, says };
  return SWAPS.includes(step) ? { at, short: 'The app is starting again', says: 'The app is starting again. This page comes back by itself.' } : { at, short: 'No connection. It goes on there', says: 'No connection to your computer right now. The update goes on there.' };
}
/** The app being away is part of the update, so nothing else has to say that it is out of reach. */
export const expected = (s: State) => s.seen && !!running(s.data) && s.away < LONG;
