import assert from 'node:assert/strict';
import { test } from 'node:test';
import { g } from './browser.ts';

// ---- the update as the page follows it, from the tap to the new page ----
const session = new Map<string, string>(); let reloads = 0; let typing = false; let answer: () => unknown = () => ({}); const asked: string[] = [];
g.sessionStorage = { getItem: (k: string) => session.get(k) ?? null, setItem: (k: string, v: string) => session.set(k, v), removeItem: (k: string) => session.delete(k) };
g.location.reload = () => { reloads++; }; g.document.querySelector = () => null; g.document.activeElement = { matches: () => typing };
g.fetch = async (u: string, o?: RequestInit) => { asked.push(`${o?.method ?? 'GET'} ${u}`); const a = answer(); if (a instanceof Error) throw a; return new Response(JSON.stringify(a), { headers: { 'content-type': 'application/json' } }); };
const { createElement } = await import('react'); const { renderToString } = await import('react-dom/server');
const { act, expected, forgetUpdate, progress, reload, running, updatedTo, useUpdateState } = await import('../src/lib/update.ts'); const { useApp } = await import('../src/lib/store.ts'); const { UpdateBar } = await import('../src/ui/UpdateBar.tsx');
const page = (run: unknown, more = {}) => ({ version: '0.5.0', next: { version: '0.6.0', news: [] }, no: null, checkedAt: 1, trouble: null, run, ...more }); 
/** Drawn on a server, a store shows how it began, so that is made the same as how it is now. */
const bar = () => { for (const x of [useApp, useUpdateState]) Object.assign(x.getInitialState(), x.getState()); return renderToString(createElement(UpdateBar)).replace(/<!-- -->/g, ''); };
const me = (update: string | null) => useApp.setState({ me: { update, version: '0.5.0', settings: {} } as any, synced: 1, newBuild: false });

test('nothing is shown without a new version, nor from what the phone still remembers', () => {
  me(null); assert.equal(bar(), ''); me('0.6.0'); assert.match(bar(), /Version 0\.6\.0/); useApp.setState({ synced: 0 }); assert.equal(bar(), '');
});
test('put off once, it stays away until the next version', () => {
  me('0.6.0'); localStorage.setItem('update-later', '0.6.0'); assert.equal(bar(), ''); me('0.7.0'); assert.match(bar(), /Version 0\.7\.0/); localStorage.removeItem('update-later');
});
test('the bar is one button for each thing that can be the matter', async () => {
  me('0.6.0'); answer = () => page(null); await reload(); assert.match(bar(), />Update<\/button>/);
  answer = () => page(null, { no: { text: 'Changed here.', ask: true } }); await reload(); assert.match(bar(), /Hermes can put it in[\s\S]*>See how<\/button>/); assert.doesNotMatch(bar(), />Update<\/button>/);
  answer = () => page({ state: 'failed', to: '0.6.0', at: 1, text: 'No.' }); await reload(); assert.match(bar(), /Update failed[\s\S]*0\.5\.0 still runs[\s\S]*>See why<\/button>/);
  answer = () => page({ state: 'failed', to: '0.5.9', at: 1, text: 'No.' }); await reload(); assert.match(bar(), />Update<\/button>/, 'an older failure says nothing about this one');
  answer = () => page({ state: 'running', step: 'try', to: '0.6.0' }); await reload(); assert.match(bar(), /Updating to 0\.6\.0[\s\S]*Trying it out first[\s\S]*progressbar/); assert.doesNotMatch(bar(), /<button/);
  useApp.setState({ me: { ...useApp.getState().me!, update: null } }); assert.match(bar(), /Updating to 0\.6\.0/, 'until the page has heard how it ended'); forgetUpdate(); assert.equal(bar(), '');
  useApp.setState({ newBuild: true }); assert.match(bar(), /The app was updated[\s\S]*>Open it<\/button>/); useApp.setState({ newBuild: false });
});
test('an older answer does not take the place of the tap', async () => {
  forgetUpdate(); let free = () => {}; const slow = new Promise<void>((r) => { free = r; }); const real = g.fetch; g.fetch = async (u: string, o?: RequestInit) => { if (o?.method !== 'POST') await slow; return real(u, o); };
  answer = () => page(null); const old = reload(); answer = () => page({ state: 'running', step: 'get', to: '0.6.0' }); await act('/api/update', { version: '0.6.0' }); answer = () => page(null); free(); await old; g.fetch = real;
  assert.ok(running(useUpdateState.getState().data)); assert.ok(asked.includes('POST /api/update')); assert.equal(useUpdateState.getState().busy, false);
});
test('being out of reach is part of it only while it is followed, and not for ever', () => {
  const run = page({ state: 'running', step: 'switch', to: '0.6.0' }) as any; const s = { data: run, error: null, busy: false, away: 0, seen: true };
  assert.equal(expected(s), true); assert.equal(expected({ ...s, seen: false }), false); assert.equal(expected({ ...s, away: 5 * 60_000 }), false); assert.equal(expected({ ...s, data: page(null) as any }), false);
  assert.equal(progress('switch', 0, false).short, 'Putting it in place'); assert.equal(progress('switch', 10, false).short, 'The app is starting again'); assert.match(progress('try', 10, true).short, /goes on there/); assert.match(progress('switch', 5 * 60_000, true).says, /update\.log/);
});
test('the version it was updated to is said once', () => { session.set('updated', '0.6.0'); assert.equal(updatedTo(), '0.6.0'); assert.equal(updatedTo(), null); assert.equal(reloads, 0); });
test('what is half typed goes along when the page starts again', async () => {
  const { beforeRestart, hold, restart, settled } = await import('../src/lib/shell.ts'); let packed = 0; beforeRestart(() => { throw new Error('full'); }); beforeRestart(() => { packed++; }); const was = reloads; restart(); assert.deepEqual([packed, reloads - was], [1, 1]);
  assert.equal(settled(), true); const free = hold(); assert.equal(settled(), false); free(); typing = true; assert.equal(settled(), false); typing = false;
});
