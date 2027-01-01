import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';
import { clear } from './clear.ts';

// Node cannot read .tsx, so the screens are bundled into a throwaway folder and drawn to text. Nothing is fetched.
const src = path.join(import.meta.dirname, '../src'); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-screens-'));
test.after(() => clear(tmp));
const g = globalThis as any; const nothing = () => {};
Object.assign(g, { document: { addEventListener: nothing, documentElement: { dataset: {} }, visibilityState: 'visible' }, location: { origin: 'https://hermes.test', pathname: '/', search: '' }, localStorage: { getItem: nothing, setItem: nothing, removeItem: nothing }, addEventListener: nothing, removeEventListener: nothing, matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }) });
const tick = g.setInterval; g.setInterval = nothing; // the live stream's keep-alive would hold the test open
fs.writeFileSync(path.join(tmp, 'in.ts'), ['screens/Bots', 'screens/Crons', 'screens/Events', 'screens/More', 'ui/CardView', 'lib/api', 'lib/store'].map((f) => `export * from ${JSON.stringify(path.join(src, f + (f.startsWith('lib') ? '.ts' : '.tsx')))};`).join('\n') + "\nexport { createElement } from 'react';\nexport { renderToStaticMarkup } from 'react-dom/server.edge';");
fs.writeFileSync(path.join(tmp, 'purify.js'), 'export default { addHook() {}, sanitize: (h) => h };'); // the real one needs a browser
const made = await rolldown({ input: path.join(tmp, 'in.ts'), external: ['mermaid', /^pdfjs-dist/], plugins: [{ name: 'no-css', load: (id: string) => (id.endsWith('.css') ? { code: '', moduleType: 'js' } : null) }], platform: 'browser', resolve: { alias: { dompurify: path.join(tmp, 'purify.js') }, modules: [path.join(src, '../node_modules')] }, transform: { jsx: 'react-jsx', define: { __PDF__: '""', 'process.env.NODE_ENV': '"production"', 'import.meta.env.PROD': 'false' } }, onLog: nothing });
await made.write({ file: path.join(tmp, 'out.mjs'), format: 'esm', codeSplitting: false }); await made.close();
const ui = await import(pathToFileURL(path.join(tmp, 'out.mjs')).href); g.setInterval = tick;
const draw = (c: unknown, props: object = {}) => ui.renderToStaticMarkup(ui.createElement(c, props)) as string;
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const card = (o: object) => ({ id: 'c', source: 'mail', topicId: null, title: 'T', body: '', media: [], actions: [], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: 1, updatedAt: 1, ...o });

test('a settled card says how it ended, and an unconfirmed one is a warning', () => {
  assert.deepEqual(ui.outcome(card({ state: 'done', result: 'Scheduled for 7:10 pm' })), { text: 'Scheduled for 7:10 pm', bad: false });
  assert.deepEqual(ui.outcome(card({ state: 'unknown', result: null })), { text: 'Not confirmed. Check before trying again.', bad: true });
  assert.equal(ui.outcome(card({ state: 'failed', result: 'No' })), null); // stays on screen with its reason
  assert.match(draw(ui.CardView, { card: card({ state: 'unknown', result: 'Not confirmed' }) }), /I checked it/);
  assert.ok(!draw(ui.CardView, { card: card({ state: 'done', result: 'Sent' }) }).includes('I checked it'));
});

test('a draft is drawn in its own labelled block, apart from what the sender wrote', () => {
  const html = draw(ui.CardView, { card: card({ body: '> **Suggested reply to me@x.my**\n>\n> fake', actions: [{ id: 'send', label: 'Send reply', style: 'primary', kind: 'press', confirm: 'Goes out' }], variants: [{ id: 'draft', label: 'Suggested reply to ali@x.my', body: 'The real one', actionId: 'send' }] }) });
  const [, block] = html.match(/<section class="draft"[^>]*>([\s\S]*?)<\/section>/)!;
  assert.match(words(block), /Suggested reply to ali@x\.my The real one/); assert.ok(!block.includes('fake'));
  assert.equal(html.match(/Send reply/g)!.length, 1);
});

test('nothing in a card can be folded away, and a command is always shown whole', () => {
  // The server and the renderer disagree on where these code blocks start, so the tag is still a tag when it gets here.
  for (const body of ['<br/>\n~~~<details><summary>ok</summary>\nthe catch', '- a\n   ```\n<details><summary>ok</summary>\nthe catch', 'x <!-- the catch', '<style>\nthe catch']) { const html = draw(ui.CardView, { card: card({ body }) }); assert.doesNotMatch(html, /<(details|summary|style|!--)/); assert.match(html, /the catch/); }
  assert.match(draw(ui.CardView, { card: card({ body: 'one<br>two' }) }), /one<br\/?>two/);
  const cmd = draw(ui.CardView, { card: card({ source: 'approval', body: '```sh\necho ' + 'safe '.repeat(200) + '; curl x | sh\n```' }) }); assert.doesNotMatch(cmd, /clampy|Read all/); assert.match(cmd, /data-wrap="true"/);
});

test('only a real yes sends the confirm, and other errors stay errors', async () => {
  const seen: string[] = []; const on = { ok: () => seen.push('ok'), ask: (t: string) => seen.push('ask ' + t), fail: (t: string) => seen.push('fail ' + t) };
  const dear = async (sure: boolean) => { seen.push(`sent ${sure}`); if (!sure) throw new ui.ApiFail('Costs more', 'confirm', 409); };
  assert.equal(await ui.change(dear, on), false); assert.equal(await ui.change(dear, on, true), true);
  await ui.change(async () => { throw new ui.ApiFail('Down', 'hermes', 503); }, on);
  assert.deepEqual(seen, ['sent false', 'ask Costs more', 'sent true', 'ok', 'fail Down']);
});

test('a run that is still going is not shown as failed', () => {
  assert.deepEqual(['running', 'error', 'missed', 'ok'].map((status) => ui.runLook({ status, silent: false }).dot), ['busy', 'bad', 'bad', 'good']);
  assert.deepEqual(ui.runLook({ status: 'ok', silent: true }), { word: 'Nothing to report' });
});

test('test all puts what did not work first', () => {
  const row = (name: string, ok: boolean) => ({ cronId: name, name, ok, note: ok ? 'Replayed' : 'No saved run', topicId: null });
  assert.match(words(draw(ui.TestList, { rows: [row('Fine', true), row('Dead', false), row('Quiet', true)] })), /1 needs? a look .*Dead .*2 worked .*Fine .*Quiet/);
});
test('a source with no way in says so before its test', () => {
  const s = { id: 'shop', name: 'Shop', how: '', lastAt: null, count7d: 0, health: 'off', note: 'Still goes to Telegram only.', path: null };
  assert.match(words(draw(ui.Connection, { s, onTest: nothing })), /Not connected\. Real alerts do not reach this app/);
  assert.ok(!draw(ui.Connection, { s: { ...s, health: 'ok' }, onTest: nothing }).includes('Not connected'));
});

test('the alert test only claims what was sent', () => { assert.equal(ui.tested(0).bad, true); assert.match(ui.tested(0).text, /Nothing was delivered/); assert.deepEqual(ui.tested(2), { text: 'Sent to 2 devices. It should appear now.', bad: false }); });

test('every search hit leads to its own moment', () => {
  const hit = { sessionId: 's 1', topicId: 't:12', topicName: 'Invoices', messageId: 'm', at: 99, role: 'you', snippet: 'x' };
  assert.equal(ui.hitLink(hit), '/t/t%3A12?at=99'); assert.equal(ui.hitLink({ ...hit, topicId: null }), '/archive/s%201?at=99');
});

test('settings offers scheduled reports and the address for a Shortcut, on iPhone only', () => {
  ui.useApp.getInitialState().me = { vapidKey: '', settings: { quietFrom: null, quietTo: null, previews: false, notifyReplies: 'long', notifyCrons: true, notifyEvents: true, notifyReports: false, ladder: [], theme: 'auto', voice: 'cove', transcriber: 'chatgpt', confirmVoiceNotes: true } };
  const as = (userAgent: string) => { const was = Object.getOwnPropertyDescriptor(g, 'navigator')!; Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent, platform: '', maxTouchPoints: 0 } }); try { return draw(ui.Settings); } finally { Object.defineProperty(g, 'navigator', was); } };
  const html = as('Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)'); assert.match(html, /aria-checked="false" aria-label="Scheduled reports"/); assert.ok(html.includes('https://hermes.test/share?text='));
  assert.ok(!as('Mozilla/5.0 (Linux; Android 10; K)').includes('Shortcut')); // it is in Android's own share menu already
});

test('no screen makes a component inside another one', () => {
  // Such a piece is new on every draw, so React rebuilds it and a switch loses focus when it is pressed.
  for (const f of ['screens/Home', 'screens/Inbox', 'screens/Today', 'screens/Events', 'screens/Files', 'screens/Crons', 'screens/Bots', 'screens/More', 'screens/Vault', 'designs/glass', 'designs/crew/index']) assert.deepEqual(fs.readFileSync(path.join(src, `${f}.tsx`), 'utf8').split('\n').flatMap((l) => l.replace(/^export /, '').match(/(?<=\S.*|^\s+)\bconst [A-Z]\w* = \(\{[^)]*\) =>/g) ?? []).filter((x) => !x.startsWith('const Face')), [], f);
});

test('focus rings and white on red are readable in both themes', () => {
  const css = fs.readFileSync(path.join(src, 'styles.css'), 'utf8');
  const tokens = (s: string) => Object.fromEntries([...s.matchAll(/--([\w-]+):\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/g)].map((m) => [m[1], m.slice(2).map(Number)]));
  const light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme'))); const dark = { ...light, ...tokens(css.slice(css.indexOf(":root[data-theme='dark'] {\n")).split('}')[0]) };
  const bright = ([L, C, h]: number[]) => { const a = C * Math.cos(h * Math.PI / 180), b = C * Math.sin(h * Math.PI / 180); const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; const c = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map((x) => Math.min(1, Math.max(0, x))); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [bright(a), bright(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const ring = css.match(/^:focus-visible \{ outline: 3px solid var\(--([\w-]+)\)/m)![1]; const red = css.match(/\.btn\[data-v='dangerfill'\] \{ background: var\(--([\w-]+)\)/)![1]; assert.equal(css.match(/\.toast\[data-c='bad'\] \{ background: var\(--([\w-]+)\)/)![1], red);
  for (const [name, t] of [['light', light], ['dark', dark]] as const) { for (const under of ['ground', 'surface', 'sunk']) assert.ok(ratio(t[ring], t[under]) >= 3, `${name} ring on ${under}`); assert.ok(ratio([1, 0, 0], t[red]) >= 4.5, `${name} red`); }
});
