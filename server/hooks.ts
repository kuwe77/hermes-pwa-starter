import type { Context, Hono } from 'hono';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { EventSeverity, HookEvent, HookSource } from '../shared/types.ts';
import { HttpError } from './cards.ts';
import { DATA_DIR } from './config.ts';
import type { Ctx, Env } from './ctx.ts';
import { preview } from './hermes/clean.ts';
import { noHtml } from './sources/text.ts';

const MIN = 60_000, WEEK = 7 * 24 * 60 * MIN;
const MAX_BYTES = 256 * 1024;
const PER_MINUTE = 120;

// ---- signing -------------------------------------------------------------
/** The same scheme and header names as Hermes' own webhooks, so one signer serves both. Seconds, then a dot, then the exact bytes. */
export const TS_HEADER = 'x-webhook-timestamp', SIG_HEADER = 'x-webhook-signature-v2';
export const sign = (secret: string, seconds: string, raw: string | Buffer) => createHmac('sha256', secret).update(`${seconds}.`).update(raw).digest('hex');
export const secretsFile = () => path.join(DATA_DIR, 'keys', 'hooks.json');
export function readSecrets(): Record<string, string> { try { return JSON.parse(fs.readFileSync(secretsFile(), 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw new Error('The webhook key file cannot be read'); } }
/** Adds a key for any source that has none. Existing keys are never replaced: a sender elsewhere may hold them. */
function ensureSecrets(): Record<string, string> {
  const have = readSecrets(); const file = secretsFile();
  const missing = Object.keys(SOURCES).filter((s) => !have[s]);
  if (missing.length) {
    for (const s of missing) have[s] = randomBytes(32).toString('hex');
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(have, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  fs.chmodSync(file, 0o600);
  return have;
}

// ---- payload helpers -----------------------------------------------------
/** `key` is the sender's own id for the thing, so the same thing sent twice is one event. */
interface Draft { key: string; type: string; title: string; body?: string; url?: string | null; severity?: EventSeverity; topicId?: string | null; at?: number | null }
type Json = any;
const line = (v: unknown, n = 160) => { const s = String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const time = (v: unknown): number | null => { const n = typeof v === 'number' ? (v < 1e11 ? v * 1000 : v) : typeof v === 'string' && v ? Date.parse(v) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };
const hash = (v: unknown) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, 24);
export function safeUrl(v: unknown): string | null {
  try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}

// ---- sources -------------------------------------------------------------
interface Source {
  name: string;
  /** The chat its events show up in, such as 't:12', or null for the Updates page only. */
  topicId: string | null;
  how: string;
  /** Turns what the sender posts into one event. Null means this app has no use for it. */
  adapt(payload: Json): Draft | null;
  /** A made-up payload in the sender's own shape, for the Test button. */
  sample(id: string): Json;
}

/** One entry for every sender. `generic` takes {id, type, title, body, url, severity, at}, which suits your own scripts; copy it to teach the app another shape. */
export const SOURCES: Record<string, Source> = {
  generic: {
    name: 'Your own scripts', topicId: null, how: 'Signed posts from this computer',
    adapt: (p) => generic(p),
    sample: (id) => ({ id, type: 'sample', title: 'A sample event', body: 'Sent to check that events reach this app.', severity: 'good' }),
  },
};

function generic(p: Json): Draft | null {
  const title = line(p?.title, 160);
  if (!title) return null;
  return { key: line(p.id, 120) || hash(p), type: line(p.type, 60) || 'event', title, body: String(p.body ?? '').slice(0, 4000), url: safeUrl(p.url), severity: ['info', 'good', 'warn', 'bad'].includes(p.severity) ? p.severity : 'info', topicId: /^(?:dm|t:\d+|app:[\w-]{1,120})$/.test(String(p.topicId)) ? p.topicId : null, at: time(p.at) };
}

// ---- storing -------------------------------------------------------------
/** Events are shown as Markdown and nearly all of them quote a stranger. Lookalikes keep the words readable and take away the means to add links, headings or a hidden rest. */
const LOOKS: Record<string, string> = { '<': '\u2039', '>': '\u203a', '[': '(', ']': ')', '`': "'", '*': '\u2217', '|': '\u00a6', '~': '\u223c', '\\': '/' };
const tame = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '').split('\n').map((l) => l.replace(/[<>[\]`*|~\\]/g, (c) => LOOKS[c]).replace(/^(?:\s*(?:#{1,6}|[+-])(?=\s|$))+|^\s*(?:=+|-+)\s*$/, '').trim()).join('\n');
const toEvent = (r: Json): HookEvent => ({ id: r.id, source: r.source, type: r.type, title: r.title, body: r.body, url: r.url, severity: r.severity, topicId: r.topic_id, at: r.at, test: !!r.test });
function put(ctx: Ctx, source: string, d: Draft, opt: { test?: boolean; quiet?: boolean; seenAt?: number } = {}): { event: HookEvent; fresh: boolean } {
  const now = Date.now(); const id = `${opt.test ? 'test:' : ''}${source}:${d.key}`;
  // Their own scripts write real Markdown and are signed on this computer, so only HTML is taken out of theirs.
  const text = source === 'generic' ? noHtml(d.body ?? '') : tame(d.body ?? '');
  const r = ctx.db.prepare('INSERT OR IGNORE INTO events(id,source,type,title,body,url,severity,topic_id,at,received_at,test) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, source, d.type, opt.test ? `Test: ${d.title}` : d.title, text, d.url ?? null, d.severity ?? 'info', d.topicId ?? SOURCES[source].topicId, Math.round(Math.min(d.at ?? now, now)), now, opt.test ? 1 : 0);
  const event = toEvent(ctx.db.prepare('SELECT * FROM events WHERE id=?').get(id));
  const fresh = r.changes > 0;
  if (fresh && !opt.quiet) {
    ctx.bus.emit({ type: 'event', event });
    const recent = (opt.seenAt ?? event.at) > now - 15 * MIN;
    if (recent && event.severity !== 'info' && ctx.settings.get().notifyEvents && !(event.topicId && ctx.topics.get(event.topicId)?.muted))
      // What happened comes first. With message text switched off, push.ts shows privateBody and the topic instead.
      void ctx.push.notify({ title: `${opt.test ? 'Test: ' : ''}${d.title}`, body: preview(text, 260) || SOURCES[source].name, privateBody: opt.test ? `A test of ${SOURCES[source].name}, not a real alert` : `New alert from ${SOURCES[source].name}`, url: '/events', tag: `event:${id}` }).catch((e) => console.error('[hooks] alert', e.message));
  }
  return { event, fresh };
}

// ---- signed ingest -------------------------------------------------------
async function readBody(c: Context): Promise<Buffer> {
  const tooBig = () => new HttpError(413, 'That event is too large', 'too_large');
  if (Number(c.req.header('content-length') ?? 0) > MAX_BYTES) throw tooBig();
  const chunks: Uint8Array[] = []; let size = 0;
  const reader = c.req.raw.body?.getReader();
  if (reader) for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { void reader.cancel().catch(() => {}); throw tooBig(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function registerIngest(app: Hono<Env>, getCtx: () => Ctx) {
  let secrets: Record<string, string> = {};
  // A damaged key file closes this door only. It is left as it is, because senders elsewhere may hold those keys.
  try { secrets = ensureSecrets(); } catch (e) { console.error('[hooks] keys', (e as Error).message); }
  const hits = new Map<string, { from: number; n: number }>();
  const limit = (key: string, max: number) => {
    const now = Date.now(); let h = hits.get(key);
    if (!h || now - h.from > MIN) hits.set(key, (h = { from: now, n: 0 }));
    if (++h.n > max) throw new HttpError(429, 'Too many events at once. Send it again in a minute.', 'rate_limited');
  };
  app.post('/hooks/:source', async (c) => {
    const source = c.req.param('source');
    // One answer for every kind of refusal, so it cannot be used to find out what exists here.
    const no = () => new HttpError(401, 'That signature was not accepted', 'bad_signature');
    const ts = c.req.header(TS_HEADER) ?? '', sig = c.req.header(SIG_HEADER) ?? '';
    if (!Object.hasOwn(SOURCES, source) || !secrets[source] || !/^\d{10}$/.test(ts) || !/^[0-9a-f]{64}$/.test(sig) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw no();
    const raw = await readBody(c);
    // Only refused posts count here, so a flood of forged ones can never shut out a real sender.
    if (!timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(sign(secrets[source], ts, raw), 'hex'))) { limit('*', PER_MINUTE * 10); throw no(); }
    limit(source, PER_MINUTE);

    // An event this app has no use for is still accepted, so the sender does not retry it.
    const r = take(getCtx(), source, c.req.header('content-type') ?? '', raw);
    return r ? c.json({ ok: true, id: r.event.id, duplicate: !r.fresh }) : c.json({ ok: true, ignored: true }, 202);
  });
}
/** A post whose signature is already checked: what it says, stored once. Null means this app has no use for it. */
export function take(ctx: Ctx, source: string, type: string, raw: Buffer, sentAt?: number): { event: HookEvent; fresh: boolean } | null {
    let payload: Json;
    try {
      payload = /^application\/x-www-form-urlencoded/i.test(type) ? Object.fromEntries(new URLSearchParams(raw.toString('utf8'))) : JSON.parse(raw.toString('utf8'));
    } catch { throw new HttpError(400, 'That event is not valid JSON', 'bad_body'); }
    let d: Draft | null;
    try { d = SOURCES[source].adapt(payload); } catch { throw new HttpError(400, 'That event is not in a shape this source sends', 'bad_body'); }
    if (d) d.at ??= sentAt;
    // A chat that is not here would be a button that leads nowhere.
    if (d?.topicId && !ctx.topics.get(d.topicId)) d.topicId = null;
    return d && put(ctx, source, d, { test: payload?.pwa_test === true, seenAt: Date.now() });
}

/** A made-up event in the source's own shape, marked so it can never pass for a real one. */
export const samplePayload = (source: string): Json => ({ ...SOURCES[source].sample(`sample-${randomUUID()}`), pwa_test: true });
export function signedRequest(payload: Json, secret: string): RequestInit {
  const raw = JSON.stringify(payload); const ts = String(Math.floor(Date.now() / 1000));
  return { method: 'POST', headers: { 'content-type': 'application/json', [TS_HEADER]: ts, [SIG_HEADER]: sign(secret, ts, raw) }, body: raw };
}

export function register(app: Hono<Env>, ctx: Ctx) {
  app.get('/api/events', (c) => {
    const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER; const source = c.req.query('source') || null;
    const limit = Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50));
    return c.json(ctx.db.prepare('SELECT * FROM events WHERE at<? AND (? IS NULL OR source=?) ORDER BY at DESC, received_at DESC LIMIT ?').all(before, source, source, limit).map(toEvent));
  });
  app.get('/api/hooks', (c) => c.json(health(ctx)));
  app.post('/api/hooks/:source/test', async (c) => {
    const source = c.req.param('source');
    if (!Object.hasOwn(SOURCES, source)) throw new HttpError(404, 'That source does not exist', 'no_source');
    const secret = readSecrets()[source];
    if (!secret) throw new HttpError(500, 'Its signing key is missing. Restart the app to make a new one.', 'no_key');
    const r = await app.request(`/hooks/${source}`, signedRequest(samplePayload(source), secret));
    const out = await r.json().catch(() => null) as Json;
    if (!r.ok || !out?.id) throw new HttpError(502, out?.error ?? 'The test event did not come through', 'test_failed');
    const { connected } = health(ctx).find((s) => s.id === source)!; const { name } = SOURCES[source];
    const note = !connected ? `This is only a sample. ${name} is not connected yet, so real ones will not reach this app.`
      : 'This is a sample made by this app. It shows that an alert gets through from here on, not that the sender is working.';
    // The sample stays in the list after the toast is gone, so it carries the same words.
    ctx.db.prepare("UPDATE events SET body=trim(body || char(10) || char(10) || ?, char(10)) WHERE id=?").run(note, out.id);
    const event = toEvent(ctx.db.prepare('SELECT * FROM events WHERE id=?').get(out.id));
    ctx.bus.emit({ type: 'event', event });
    return c.json({ event, connected, note });
  });
}

function health(ctx: Ctx): HookSource[] {
  return Object.entries(SOURCES).map(([id, s]) => {
    const { last, n } = ctx.db.prepare('SELECT max(at) last, sum(at>?) n FROM events WHERE source=? AND test=0').get(Date.now() - WEEK, id) as { last: number | null; n: number | null };
    const connected = last !== null || id === 'generic';
    return { id, name: s.name, how: s.how, lastAt: last, count7d: n ?? 0, path: `/hooks/${id}`, connected, health: n ? 'ok' as const : connected ? 'quiet' as const : 'off' as const, note: connected ? 'Ready. scripts/hook-send.ts shows how to sign and send one.' : 'Nothing has come in yet.' };
  });
}
