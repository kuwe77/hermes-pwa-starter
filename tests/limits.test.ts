import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';
import { createLimits, readOptions } from '../server/limits.ts';
import { nearEnd, tight, type Limit } from '../shared/limits.ts';

const { front, until, cash } = await import('../src/ui/Limits.tsx' as string);
const { buildOf, Toy } = await import('../src/designs/crew/Toy.tsx' as string);
const T = Date.parse('2026-12-27T10:00:00Z'); const at = (h: number) => new Date(T + h * 36e5).toISOString();
const w = (label: string, used_percent: number, hours: number, scope = 'account') => ({ label, used_percent, resets_at: at(hours), scope });
const claude = [w('Current session', 2, 4), w('Current week', 48, 70)];
const answer = { providers: [
  { slug: 'anthropic', name: 'Anthropic', authenticated: true, usage: { windows: claude } },
  { slug: 'claude-code', name: 'Claude Code', authenticated: true, usage: { windows: [...claude, w('Opus week', 0, 70, 'model')] } },
  { slug: 'openai-codex', name: 'Codex', authenticated: true, usage: { windows: [w('Weekly', 10, 90)] } },
  { slug: 'deepseek', name: 'DeepSeek', authenticated: true }, { slug: 'zai', name: 'Z.AI', authenticated: true }, { slug: 'xai', name: 'xAI', authenticated: false, usage: { windows: [w('Weekly', 99, 1)] } },
] };
const make = (o: { options?: () => Promise<any>; money?: (of: string[]) => Promise<any> } = {}) => { const c = { t: T, asked: 0, paid: 0 }; return { c, get: createLimits({ now: () => c.t, wait: async () => {}, options: async () => { c.asked++; return (o.options ?? (async () => answer))(); }, money: async (of) => { c.paid++; return (o.money ?? (async () => ({ deepseek: { left: 7.5, currency: 'USD', ok: true } })))(of); } }) }; };

test('one line per account: the same Claude account signed in twice is shown once, and only what reports is shown', async () => {
  const r = await make().get();
  assert.deepEqual(r.items.map((x) => x.name), ['Claude', 'ChatGPT', 'DeepSeek']); assert.equal(r.failed, false);
  assert.deepEqual(r.items[0].windows.map((x) => [x.label, x.used, !!x.part]), [['5 hours', 2, false], ['This week', 48, false], ['Opus this week', 0, true]]);
  assert.deepEqual(r.items[2].money, { left: 7.5, currency: 'USD', ok: true });
});
test('two different accounts of one service keep their own line', () => {
  const two = { providers: [{ slug: 'openai-codex', authenticated: true, usage: { accounts: [{ windows: [w('Weekly', 10, 90)] }, { windows: [w('Weekly', 80, 20)] }] } }] };
  return make({ options: async () => two }).get().then((r) => assert.deepEqual(r.items.map((x) => x.name), ['ChatGPT 1', 'ChatGPT 2']));
});
test('Hermes answers empty the first time and has the numbers the second time', async () => {
  let n = 0; const m = make({ options: async () => (n++ ? answer : { providers: answer.providers.map(({ usage, ...p }: any) => p) }) });
  assert.equal((await m.get()).items.length, 3); assert.equal(m.c.asked, 2);
});
test('a look costs something, so it is not repeated for every page that opens', async () => {
  const m = make(); await m.get(); await m.get(); await m.get(true); assert.equal(m.c.asked, 2); assert.equal(m.c.paid, 1);
  m.c.t += 31_000; await m.get(true); assert.equal(m.c.asked, 4); assert.equal(m.c.paid, 2);
});
test('when Hermes cannot be reached the last numbers stand, and it says so', async () => {
  let down = false; const m = make({ options: async () => { if (down) throw new Error('down'); return answer; } }); await m.get(); down = true; m.c.t += 60_000;
  const r = await m.get(true); assert.equal(r.failed, true); assert.equal(r.items.length, 3); assert.equal(r.at, T);
});
test('a window that has started again is not shown with its old number', async () => { const m = make({ money: async () => ({}) }); await m.get(); m.c.t += 5 * 36e5; const down = await m.get(); assert.ok(!down.items.some((x) => x.windows.some((y) => y.label === '5 hours'))); });
test('a login that is gone takes its numbers along', async () => {
  let gone = false; const m = make({ options: async () => (gone ? { providers: [answer.providers[2]] } : answer) }); await m.get(); gone = true; m.c.t += 31_000;
  assert.deepEqual((await m.get(true)).items.map((x) => x.name), ['ChatGPT']);
});
test('when one of two logins of the same account stops reporting, its old numbers do not become a second account', async () => {
  let later = false; const now = { providers: [{ ...answer.providers[0], usage: undefined }, { ...answer.providers[1], usage: { windows: [w('Current session', 40, 4), w('Current week', 62, 70)] } }] };
  const m = make({ options: async () => (later ? now : answer) }); await m.get(); later = true; m.c.t += 31_000; const r = await m.get(true); assert.deepEqual(r.items.map((x) => [x.name, x.windows[0].used]), [['Claude', 40]]);
});
test('two unused accounts look alike and are still two', () => { const u = { windows: [w('Weekly', 0, 90)] }; return make({ options: async () => ({ providers: [{ slug: 'openai-codex', authenticated: true, usage: { accounts: [u, u] } }] }) }).get().then((r) => assert.equal(r.items.length, 2)); });
test('numbers Hermes no longer sends keep the time they are from', async () => {
  let quiet = false; const m = make({ options: async () => (quiet ? { providers: answer.providers.map(({ usage, ...p }: any) => p) } : answer) }); await m.get(); quiet = true; m.c.t += 30 * 60_000;
  const r = await m.get(true); assert.equal(r.items[0].at, T); assert.equal(r.at, T + 30 * 60_000);
});
test('half a first look still has a time', async () => { let n = 0; const r = await make({ options: async () => { if (n++) throw new Error('down'); return answer; } }).get(); assert.equal(r.failed, true); assert.equal(r.at, T); assert.ok(r.items.length); });
test('odd answers are read as nothing', () => { for (const x of [null, {}, { providers: 'x' }, { providers: [null, { slug: 'a', authenticated: true, usage: { windows: [{ label: 'x' }] } }] }]) assert.deepEqual(readOptions(x).rows, []); });

const one = (name: string, used: number, o: Partial<Limit> = {}): Limit => ({ id: name, name, windows: [{ label: 'This week', used, resetsAt: null }], money: null, at: T, ...o });
test('the ring shows the window that ends first, not one that only counts a single model', () => {
  const l = one('Claude', 48, { windows: [{ label: '5 hours', used: 2, resetsAt: null }, { label: 'This week', used: 48, resetsAt: null }, { label: 'Opus this week', used: 100, resetsAt: null, part: true }] });
  assert.equal(tight(l)!.used, 48); assert.equal(nearEnd(l), false); assert.equal(nearEnd(one('A', 90)), true);
  assert.equal(nearEnd(one('D', 0, { windows: [], money: { left: 0, currency: 'USD', ok: false } })), true);
});
test('with too many services the ones closest to the end stay, in their usual order', () => assert.deepEqual(front([one('A', 5), one('B', 90), one('C', 40), one('D', 60)]).map((x: Limit) => x.name), ['B', 'C', 'D']));
test('times and money read naturally', () => { assert.equal(until(235 * 60_000), '3h 55m'); assert.equal(until(82 * 36e5), '3d 10h'); assert.equal(until(10), '1m'); assert.equal(cash({ left: 7.5, currency: 'USD', ok: true }), '$7.50'); });

test('Crew: every id gets a real toy, also the ones that once left the screen blank', () => {
  for (const id of ['release-operator', 'research-architect', ...Array.from({ length: 500 }, (_, i) => `bot-${i}`)]) { const [coat, body, hat] = buildOf(id); assert.ok(coat && body >= 0 && body < 6 && hat >= 0 && hat < 6, id); }
  for (const id of ['release-operator', 'research-architect']) assert.match(draw(h(Toy, { id, name: id })), /<svg/);
});
