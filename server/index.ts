import { body } from './body.ts';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { compress } from 'hono/compress';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DIST, ORIGINS, PORT } from './config.ts';
import { openStore } from './db.ts';
import { createBus } from './bus.ts';
import { createSettings } from './settings.ts';
import { createCards, HttpError, registerCards } from './cards.ts';
import { createChat } from './chat.ts';
import { GatewayLink } from './hermes/link.ts';
import type { Ctx, Env, Module } from './ctx.ts';
import { createAuth } from './auth.ts';
import { createPush } from './push.ts';
import { copiesHere, registerClipboard } from './clipboard.ts';
import { createFiles } from './files.ts';
import * as voice from './voice.ts';
import * as crons from './crons.ts';
import * as hooks from './hooks.ts';
import * as bots from './bots.ts';
import * as sources from './sources/index.ts';
import * as extras from './extras.ts';
import * as vault from './vault.ts';
import * as pa from './pa.ts';
import * as plugins from './plugins.ts';
import * as update from './update.ts';
import * as limits from './limits.ts';
import * as categories from './categories.ts';

/** The names of the page's own files. The app reads them off the page it is running (src/lib/shell.ts), so it knows when it is behind. */
let seen = { at: 0, name: 'dev' };
function latest(): string { try { const f = path.join(DIST, 'index.html'); const at = fs.statSync(f).mtimeMs; if (at !== seen.at) seen = { at, name: fs.readFileSync(f, 'utf8').match(/\/assets\/[\w.-]+\.(?:js|css)/g)?.join() || 'dev' }; return seen.name; } catch { return 'dev'; } }

export async function build(opts: { dbFile?: string; connect?: boolean; call?: (bot: string) => GatewayLink; rooms?: () => GatewayLink } = {}) {
  const db = openStore(opts.dbFile);
  const bus = createBus();
  const gw = new GatewayLink();
  const settings = createSettings(db, bus);
  const app = new Hono<Env>();
  const audit = (deviceId: string | null, action: string, detail?: string) => { db.prepare('INSERT INTO audit(at,device_id,action,detail) VALUES(?,?,?,?)').run(Date.now(), deviceId, action, detail?.slice(0, 500) ?? null); };

  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message, code: e.code }, e.status as 400);
    console.error('[http]', c.req.method, new URL(c.req.url).pathname, e);
    return c.json({ error: 'Something went wrong on the computer', code: 'internal' }, 500);
  });
  const sec = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
  if (process.env.HERMES_PWA_LOG) app.use('*', async (c, next) => { const t = Date.now(); console.log('>', c.req.path); await next(); console.log('<', c.req.path, c.res.status, Date.now() - t); });
  app.use('*', async (c, next) => {
    await next();
    if (!c.res.headers.has('content-security-policy')) c.header('content-security-policy', sec);
    c.header('x-content-type-options', 'nosniff'); c.header('referrer-policy', 'no-referrer');
    c.header('permissions-policy', 'camera=(self), microphone=(self), geolocation=()');
    if (c.req.path.startsWith('/api/') && !c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  });

  // They are often on 4G through Tailscale, which passes bytes on as they are. The live stream must never sit in a buffer, and files keep their own lengths.
  const small = compress();
  app.use('*', (c, next) => (c.req.path === '/api/live' || /^\/(?:api\/files|hooks)\//.test(c.req.path) ? next() : small(c, next)));

  const push = createPush(db, bus, settings);
  const cards = createCards(db, bus, { opened: (c) => push.opened(c), settled: (c) => push.settled(c) });
  push.bindCards(cards);
  const files = createFiles(db);
  const auth = createAuth(db, audit, { joined: (name) => void push.notify({ title: 'New device signed in', body: `Not you? Sign it out under More, Settings, and remove it from Tailscale. It calls itself: ${name}`, privateBody: 'A new device signed in. Not you? Open Settings.', url: '/settings', tag: 'device', urgent: true }) });
  // Hooks carry their own signatures, so they sit in front of the device check.
  hooks.registerIngest(app, () => ctx);
  auth.register(app);
  app.use('/api/*', auth.guard); auth.lock.register(app);

  const base = { db, bus, gw, settings, cards, files, push, audit };
  const chat = createChat(app, base, opts.call, opts.rooms ?? (opts.connect === false ? null : () => new GatewayLink(undefined, true)));
  const ctx: Ctx & { cards: typeof cards } = { ...base, topics: chat };

  const updates = update.register(app, ctx);
  app.get('/api/me', (c) => c.json({ device: auth.describe(c.var.device), build: latest(), link: gw.state, vapidKey: push.vapidKey(), settings: settings.get(), lock: auth.lock.view(c.var.device.id), here: copiesHere(c), version: updates.version, update: updates.next() }));
  app.patch('/api/settings', async (c) => c.json(settings.set(cleanSettings(await body(c)))));
  app.get('/api/live', (c) => streamSSE(c, async (s) => {
    const from = Number(c.req.header('last-event-id') || c.req.query('from') || 0);
    let chain = Promise.resolve(); let open = true;
    const write = (id: number, data: object) => { chain = chain.then(() => (open ? s.writeSSE({ id: String(id), data: JSON.stringify(data) }) : undefined)).catch(() => { open = false; }); };
    // Listening starts in the same breath as the replay is read, and both share one queue, so nothing falls between them.
    const missed = from ? bus.since(from) : null; const off = bus.on((e, seq) => write(seq, e));
    // The hello carries the oldest id: a phone cut off mid-replay then asks for the rest again.
    write(missed ? from : bus.seq, { type: 'hello', seq: bus.seq, build: latest(), link: gw.state, replayed: !!missed });
    for (const m of missed ?? []) write(m.seq, m.event);
    s.onAbort(() => { open = false; off(); });
    while (open) { await s.sleep(20_000); if (open) await s.writeSSE({ event: 'ping', data: '1' }).catch(() => { open = false; }); }
    off();
  }));
  registerCards(app, ctx);
  push.register(app); files.register(app, ctx); registerClipboard(app, ctx);
  for (const m of [voice, crons, hooks, bots, sources, pa, extras, vault, plugins, limits, categories] as Module[]) await m.register(app, ctx);
  app.all('/api/*', () => { throw new HttpError(404, 'Not found', 'not_found'); });

  if (fs.existsSync(DIST)) {
    const root = path.relative(process.cwd(), DIST) || '.';
    app.use('/assets/*', async (c, next) => { await next(); if (c.res.ok && c.res.status === 200) c.header('cache-control', 'public, max-age=31536000, immutable'); });
    app.use('*', serveStatic({ root }));
    // Never the page in place of a script: a phone would keep it under the script's name and open blank from then on.
    app.get('/assets/*', (c) => c.body(null, 404, { 'cache-control': 'no-store' }));
    app.get('*', (c) => { c.header('cache-control', 'no-cache'); return c.html(fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')); });
  }
  chat.start();
  if (opts.connect !== false) gw.start();
  return { app, ctx, gw };
}
function cleanSettings(b: any) {
  const out: any = {}; const hm = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (const k of ['quietFrom', 'quietTo']) if (b[k] === null || hm.test(b[k])) out[k] = b[k];
  for (const k of ['previews', 'notifyCrons', 'notifyEvents', 'notifyReports', 'confirmVoiceNotes', 'updates']) if (typeof b[k] === 'boolean') out[k] = b[k];
  if (['always', 'long', 'never'].includes(b.notifyReplies)) out.notifyReplies = b.notifyReplies;
  if (['auto', 'light', 'dark'].includes(b.theme)) out.theme = b.theme;
  if (typeof b.design === 'string' && /^[a-z]{2,20}$/.test(b.design)) out.design = b.design;
  if (b.heads && typeof b.heads === 'object') { const ok = Object.entries(b.heads).filter(([k, v]) => /^(t:\d{1,12}|app:[\w-]{1,80}|bot:[\w.-]{1,64})$/.test(k) && typeof v === 'string' && /^[a-z]{2,20}$/.test(v)).slice(0, 300); if (ok.length) out.heads = Object.fromEntries(ok); }
  if (['chatgpt', 'local'].includes(b.transcriber)) out.transcriber = b.transcriber;
  if (typeof b.voice === 'string' && /^[a-z]{2,20}$/.test(b.voice)) out.voice = b.voice;
  if (Array.isArray(b.ladder)) out.ladder = b.ladder.map(Number).filter((n: number) => n >= 1 && n <= 1440).slice(0, 8);
  return out;
}

if (import.meta.main) {
  const { app, gw } = await build();
  const server = serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, () => console.log(`Hermes PWA on http://localhost:${PORT} · data ${DATA_DIR} · ${[...ORIGINS][0]}`));
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { gw.stop(); server.close(); setTimeout(() => process.exit(0), 300).unref(); });
}
