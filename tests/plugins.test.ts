import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { clear } from './clear.ts';
// Hermes is a stand-in here: nothing on this computer is added, turned off or removed.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-plugins-')); process.env.HERMES_HOME = path.join(root, 'hermes'); process.env.HERMES_PWA_DATA = path.join(root, 'data'); test.after(() => clear(root));
const { HttpError } = await import('../server/cards.ts'); const P = await import('../server/plugins.ts'); const { RpcError } = await import('../server/hermes/link.ts');
const sha = 'a'.repeat(40); const entry = (name: string, x: object = {}) => ({ name, title: '', about: '', by: 'someone', tier: 'community', kind: 'tools', version: '1.0.0', sha, repo: 'https://github.com/a/b', needs: [], issues: [], tools: 1, parts: 1, tooOld: false, ...x }) as any;
const market = [entry('zeta-mail', { about: 'Reads calendar invites' }), entry('calendar', { title: 'Calendar' }), entry('spotify', { tier: 'official', about: 'Play music, or a calendar song' }), entry('skin', { kind: 'desktop', parts: 0 }), entry('future', { tooOld: true }), entry('weixin', { kind: 'platform' }), entry('notes-memory', { kind: 'memory' })];
const row = (key: string, x: object = {}) => ({ name: key, key, version: '1.0.0', description: 'Does things', source: 'user', status: 'enabled', install_dir: '/Users/me/secret/place', ...x });
const LIVE = { ok: true, activation: { name: 'x' } }; const no = (m: string, data?: object) => new RpcError({ code: 5026, message: m, data });
function setup(answer: (p: any) => any = () => LIVE, opt: { settle?: number; jam?: () => boolean } = {}) {
  const asked: any[] = []; const notes: string[] = []; const list: any[] = [row('hermes-pwa'), row('my-mail-replies'), row('extra_push', { source: 'git', update_available: true }), row('weixin', { catalog_name: 'weixin', catalog_version: '1.1.0', catalog_sha: sha, update_available: true }), row('image_gen/xai', { name: 'xai', source: 'bundled' }), row('platforms/telegram', { source: 'bundled' })];
  const app = new Hono<any>(); app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e) }, 500)));
  P.register(app, { audit: (_d: unknown, a: string, x?: string) => { if (opt.jam?.()) throw new Error('database is locked'); notes.push(`${a} ${x}`); }, gw: { rpc: async (m: string, p: any) => { assert.equal(m, 'plugins.manage'); if (p.action === 'list') return { plugins: list.map((r) => ({ ...r })) }; if (p.action === 'inspect') { const r = await answer(p); return r?.capabilities || r?.sha || r?.ok === false ? r : { ok: true, sha }; } asked.push(p); return answer(p); } } } as any, { market: async () => market, settle: opt.settle ?? 1 });
  const call = async (method: string, url: string, json?: object) => { const r = await app.request(url, { method, headers: { 'content-type': 'application/json' }, body: json && JSON.stringify(json) }); return { status: r.status, json: await r.json() as any }; };
  const done = async () => { for (let i = 0; i < 200; i++) { const j = (await call('GET', '/api/plugins/jobs')).json.at(-1); if (j && j.state !== 'busy') return j; await new Promise((r) => setTimeout(r, 5)); } throw new Error('never finished'); };
  return { call, asked, notes, done, list };
}
test('plugins: their own, the marketplace ones and the built-in ones are told apart, and no folder path leaves the computer', async () => {
  const t = setup(); const { json } = await t.call('GET', '/api/plugins'); assert.deepEqual(json.mine.map((p: any) => [p.name, p.from, p.on]), [['Extra push', 'own', true], ['Hermes PWA', 'own', true], ['My mail replies', 'own', true], ['Weixin', 'market', true]]);
  assert.deepEqual(json.builtin.map((p: any) => p.name), ['Telegram chat', 'xAI pictures']); assert.equal(json.mine[3].next, '1.1.0'); assert.ok(!json.mine[1].fixed); assert.deepEqual([json.mine[0].update, json.mine[0].outside], [false, true]); assert.ok(json.builtin[0].fixed); assert.ok(!JSON.stringify(json).includes('secret'));
});
test('marketplace: a name comes before a mention, Hermes\' own before the rest, and what they have is marked', async () => {
  const t = setup(); const names = async (q: string) => (await t.call('GET', `/api/plugins/market?q=${q}`)).json.items.map((x: any) => x.name);
  assert.deepEqual(await names('calendar'), ['calendar', 'spotify', 'zeta-mail']); assert.equal((await names(''))[0], 'spotify'); assert.deepEqual(await names('calendar%20invites'), ['zeta-mail']); assert.deepEqual(await names('nothing-like-it'), []);
  const all = (await t.call('GET', '/api/plugins/market')).json; assert.equal(all.items.find((x: any) => x.name === 'weixin').have, 'weixin'); assert.equal(all.next, null);
  assert.match((await t.call('GET', '/api/plugins/market/skin')).json.no, /desktop app/); assert.match((await t.call('GET', '/api/plugins/market/future')).json.no, /newer Hermes/); assert.equal((await t.call('GET', '/api/plugins/market/calendar')).json.no, ''); assert.equal((await t.call('GET', '/api/plugins/market/nope')).status, 404);
});
test('adding: only a reviewed name at the version they saw, never a link, never forced', async () => {
  const t = setup(() => ({ ...LIVE, enabled: true, missing_env: ['CAL_KEY'] })); const add = (n: string, b: object) => t.call('POST', `/api/plugins/market/${encodeURIComponent(n)}/add`, b);
  assert.equal((await add('https://github.com/a/b', { sha })).status, 404); assert.equal((await add('calendar', { sha: 'b'.repeat(40) })).status, 409); assert.equal((await add('calendar', {})).status, 409); assert.equal((await add('weixin', { sha })).status, 409); assert.equal((await add('skin', { sha })).status, 409); assert.equal((await add('future', { sha })).status, 409); assert.equal(t.asked.length, 0);
  assert.equal((await add('calendar', { sha, force: true, ref: 'x', identifier: 'evil/repo' })).status, 202); const j = await t.done(); assert.deepEqual(t.asked, [{ action: 'install', catalog_name: 'calendar', inspected_sha: sha, enable: true }]);
  assert.equal(j.state, 'done'); assert.match(j.text, /CAL_KEY/); assert.equal(j.warn, true); assert.deepEqual(t.notes, [`plugin.add calendar ${sha}`]);
});
test('adding: a plugin Hermes refuses says why, and two never run at once', async () => {
  let go = () => {}; const t = setup((p) => p.action === 'inspect' ? {} : new Promise((_ok, bad) => { go = () => bad(no(`Security scan blocked it in ${os.homedir()}/.hermes`)); })); await t.call('POST', '/api/plugins/market/calendar/add', { sha });
  assert.equal((await t.call('POST', '/api/plugins/market/spotify/add', { sha })).status, 409); assert.equal((await t.call('POST', '/api/plugins/weixin/on', { on: false })).status, 409); assert.equal((await t.call('DELETE', '/api/plugins/weixin')).status, 409); go(); const j = await t.done(); assert.equal(j.state, 'failed'); assert.match(j.text, /blocked it in ~\/\.hermes/); assert.equal(t.asked.length, 1);
});
test('changing: the built-in ones stay, and only a marketplace one can be removed', async () => {
  const t = setup((p) => (p.action === 'toggle' ? { ok: true, restart_required: true } : { ok: true }));
  assert.equal((await t.call('POST', `/api/plugins/${encodeURIComponent('platforms/telegram')}/on`, { on: false })).status, 404); assert.equal((await t.call('POST', '/api/plugins/..%2F..%2Fx/on', { on: true })).status, 404); assert.equal((await t.call('POST', '/api/plugins/weixin/on', { on: 'no' })).status, 400);
  assert.equal((await t.call('DELETE', '/api/plugins/my-mail-replies')).status, 409); assert.equal((await t.call('DELETE', '/api/plugins/hermes-pwa')).status, 409); assert.equal(t.asked.length, 0);
  assert.match((await t.call('POST', '/api/plugins/my-mail-replies/on', { on: false })).json.text, /restarts/); assert.equal((await t.call('DELETE', '/api/plugins/weixin')).json.text, 'It stops fully when Hermes next restarts.'); assert.deepEqual(t.asked, [{ action: 'toggle', key: 'my-mail-replies', enable: false }, { action: 'remove', name: 'weixin' }]);
});
test('updating: a version that wants more asks first, about that very version, and nothing is forced', async () => {
  const t = setup((p) => (p.accept_capabilities ? LIVE : { ok: false, consent_required: true, sha, delta_lines: ['host capabilities: conversation.cards'] })); const up = (b: object) => t.call('POST', '/api/plugins/weixin/update', b); await up({ yes: true }); let j = await t.done(); assert.equal(j.state, 'ask'); assert.deepEqual(j.more, ['Wants special permission: conversation.cards']); assert.deepEqual(t.asked.at(-1), { action: 'update', name: 'weixin' });
  const w = t.list.find((r) => r.key === 'weixin'); w.catalog_sha = 'c'.repeat(40); await up({ yes: j.id }); j = await t.done(); assert.equal(j.state, 'ask'); assert.ok(!t.asked.at(-1).accept_capabilities, 'a newer one than they were shown asks again');
  await t.call('GET', '/api/plugins'); w.catalog_sha = sha; await t.call('GET', '/api/plugins'); await up({ yes: j.id }); j = await t.done(); assert.equal(j.state, 'done'); assert.match(j.text, /allowed on the computer/); assert.deepEqual(t.asked.at(-1), { action: 'update', name: 'weixin', accept_capabilities: true });
  const b = setup(() => ({ ok: false, scan_blocked: true, error: 'x' })); await b.call('POST', '/api/plugins/weixin/update', { force: true }); const k = await b.done(); assert.equal(k.state, 'failed'); assert.match(k.text, /safety check/); assert.deepEqual(b.asked, [{ action: 'update', name: 'weixin' }]);
  assert.equal((await b.call('POST', '/api/plugins/extra_push/update', {})).status, 409); assert.equal(b.asked.length, 1);
});
test('a plugin counts as working only when Hermes says it started', async () => {
  const text = async (a: object, n = 'calendar') => { const t = setup(() => a); await t.call('POST', `/api/plugins/market/${n}/add`, { sha }); return t.done(); };
  assert.match((await text(LIVE)).text, /Works from the next chat/); const j = await text({ ok: true, activation: null }); assert.match(j.text, /has not started it/); assert.equal(j.warn, true); assert.match((await text({ ok: true, activation: null }, 'notes-memory')).text, /choose it as the memory/); assert.match((await text({ ok: true, activation: { load_error: 'x' } })).text, /could not start/); assert.match((await text({ ...LIVE, restart_required: true })).text, /restarts/);
});
test('adding: one that Hermes keeps but will not turn on is not called missing', async () => { const t = setup((p) => { if (p.action === 'install') throw no('enable refused: numpy does not fit'); return {}; }); await t.call('POST', '/api/plugins/market/calendar/add', { sha }); const j = await t.done(); assert.equal(j.state, 'done'); assert.match(j.text, /turned off.*numpy does not fit/); });
test('adding: a special permission is asked for in words first, and granted only for what was shown', async () => {
  const t = setup((p) => (p.action === 'inspect' ? { ok: true, sha, capabilities: { declared: ['conversation.cards'], hash: 'h1', descriptions: { 'conversation.cards': 'Post cards into your chats' } } } : LIVE)); await t.call('POST', '/api/plugins/market/calendar/add', { sha }); const j = await t.done();
  assert.equal(j.state, 'ask'); assert.deepEqual(j.more, ['Post cards into your chats']); assert.equal(t.asked.length, 0); assert.equal((await t.call('POST', '/api/plugins/market/calendar/add', { yes: 12345 })).status, 409); assert.equal((await t.call('POST', '/api/plugins/market/spotify/add', { yes: j.id })).status, 202); assert.equal((await t.done()).state, 'ask'); assert.equal(t.asked.length, 0);
  await t.call('POST', '/api/plugins/market/calendar/add', { yes: j.id }); assert.equal((await t.done()).state, 'done'); assert.deepEqual(t.asked, [{ action: 'install', catalog_name: 'calendar', inspected_sha: sha, enable: true, capability_consent: { sha, hash: 'h1' } }]);
});
test('a lost answer is never called a failure, and the list settles it', async () => {
  const t = setup((p) => { if (p.action === 'install') { setTimeout(() => t.list.push(row('calendar', { catalog_name: 'calendar' })), 10); throw new Error('Hermes disconnected. The result is unknown.'); } return {}; }); await t.call('POST', '/api/plugins/market/calendar/add', { sha }); const j = await t.done(); assert.equal(j.state, 'done'); assert.equal(j.warn, true);
  const u = setup((p) => { if (p.action === 'install' || p.action === 'toggle') throw new Error('Hermes took too long to answer'); return {}; }); await u.call('POST', '/api/plugins/market/calendar/add', { sha }); assert.equal((await u.done()).state, 'unsure'); assert.equal((await u.call('POST', '/api/plugins/weixin/on', { on: false })).status, 504);
});
test('one change at a time, whichever kind comes first', async () => {
  let go = () => {}; const t = setup((p) => (p.action === 'toggle' ? new Promise((ok) => { go = () => ok(LIVE); }) : LIVE)); const first = t.call('POST', '/api/plugins/weixin/on', { on: false }); await new Promise((r) => setTimeout(r, 10));
  const rest = await Promise.all([t.call('DELETE', '/api/plugins/weixin'), t.call('POST', '/api/plugins/weixin/update', {}), t.call('POST', '/api/plugins/market/calendar/add', { sha })]); assert.deepEqual(rest.map((r) => r.status), [409, 409, 409]); assert.equal(t.notes.length, 1); go(); assert.equal((await first).status, 200); assert.equal((await t.call('DELETE', '/api/plugins/weixin')).status, 200);
});
test('how it ended stays until they clear it, and a running one cannot be cleared', async () => {
  let go = () => {}; const t = setup((p) => (p.action === 'toggle' ? new Promise((ok) => { go = () => ok(LIVE); }) : LIVE)); const j = (await t.call('POST', '/api/plugins/weixin/on', { on: true })).json; assert.equal(j.what, 'on'); await t.call('DELETE', `/api/plugins/jobs/${j.id}`); assert.equal((await t.call('GET', '/api/plugins/jobs')).json.length, 1); go(); await t.done(); assert.equal((await t.call('GET', '/api/plugins')).json.jobs.length, 1); await t.call('DELETE', `/api/plugins/jobs/${j.id}`); assert.equal((await t.call('GET', '/api/plugins/jobs')).json.length, 0);
});
test('nothing can leave the page locked: a failed note in the log, or an answer that never came', async () => {
  let jam = true; const t = setup(undefined, { jam: () => jam }); assert.equal((await t.call('DELETE', '/api/plugins/weixin')).status, 500); jam = false; assert.equal((await t.call('DELETE', '/api/plugins/weixin')).status, 200);
  const u = setup((p) => { if (p.action === 'toggle') { setTimeout(() => { u.list.find((r) => r.key === 'weixin').status = 'disabled'; }, 25); throw new Error('Hermes took too long to answer'); } return LIVE; }, { settle: 5 }); assert.equal((await u.call('POST', '/api/plugins/weixin/on', { on: false })).status, 504); assert.equal((await u.call('DELETE', '/api/plugins/weixin')).status, 409, 'Hermes is still on it'); await new Promise((r) => setTimeout(r, 80)); assert.equal((await u.call('DELETE', '/api/plugins/weixin')).status, 200);
});
test('a lost answer is settled by what changed, not by what the list leaves out', async () => {
  const lose = (does: string, then: (l: any[]) => void) => { const t = setup((p) => { if (p.action === does) { then(t.list); throw new Error('Hermes disconnected. The result is unknown.'); } return {}; }); return t; }; const wx = (l: any[]) => l.find((r) => r.key === 'weixin');
  const a = lose('update', (l) => { wx(l).update_available = false; }); await a.call('POST', '/api/plugins/weixin/update', {}); assert.equal((await a.done()).state, 'unsure'); const b = lose('update', (l) => { wx(l).installed_sha = 'd'.repeat(40); }); await b.call('POST', '/api/plugins/weixin/update', {}); assert.equal((await b.done()).state, 'done');
  const c = lose('install', (l) => { l.push(row('calendar', { catalog_name: 'calendar', status: 'not enabled' })); }); await c.call('POST', '/api/plugins/market/calendar/add', { sha }); assert.match((await c.done()).text, /turned off/); const d = lose('inspect', () => {}); await d.call('POST', '/api/plugins/market/calendar/add', { sha }); const j = await d.done(); assert.equal(j.state, 'failed'); assert.match(j.text, /before anything was added/); assert.equal(d.asked.length, 0);
});
test('a catalog entry that names a release is added at the commit behind it', async () => { const deep = 'e'.repeat(40); const t = setup((p) => (p.action === 'inspect' ? { ok: true, sha: deep } : LIVE)); await t.call('POST', '/api/plugins/market/calendar/add', { sha }); assert.equal((await t.done()).state, 'done'); assert.equal(t.asked[0].inspected_sha, deep); });
test('a reply cut off half way is a failure, and a search they have moved on from is not an empty page', async () => {
  const { api } = await import('../src/lib/api.ts'); const real = globalThis.fetch; const cut = (e: Error) => { globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => { throw e; } })) as any; }; const abort = Object.assign(new Error('x'), { name: 'AbortError' });
  try { cut(new SyntaxError('Unexpected end')); await assert.rejects(api('/x'), /cut off/); cut(abort); await assert.rejects(api('/x'), (e: Error) => e.name === 'AbortError'); } finally { globalThis.fetch = real; }
});
test('Hermes being away is said plainly', async () => { const app = new Hono<any>(); app.onError((e: any, c) => c.json({ error: e.message }, e.status ?? 500)); P.register(app, { audit() {}, gw: { rpc: async () => { throw new Error('Hermes is not reachable right now'); } } } as any, { market: async () => market }); const r = await app.request('/api/plugins'); assert.equal(r.status, 503); assert.match((await r.json() as any).error, /not reachable/); });
