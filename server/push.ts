import type { Hono } from 'hono';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { generateVAPIDKeys, getVapidHeaders, sendNotification } from 'web-push';
import type { Card, CardSource, Topic } from '../shared/types.ts';
import { holds } from '../shared/pa.ts';
import type { Bus, CardsApi, Ctx, Env, PushApi } from './ctx.ts';
import { body } from './body.ts';
import { HttpError, isOpen } from './cards.ts';
import { DATA_DIR, PUBLIC_ORIGIN } from './config.ts';
import { preview } from './hermes/clean.ts';

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
/** Cards that arrive together, or repeats that fall due together, become one alert. */
const GATHER = 300, LOOK_AHEAD = 30 * SEC;
const RETRIES = [5 * SEC, 30 * SEC];
const URGENT = new Set<CardSource>(['question', 'approval']);
/** A reminder is their own request for that moment, so neither mute nor quiet hours may swallow it. */
const isReminder = (c: Card) => c.id.startsWith('r:');
/** What the lock screen says when message text is hidden. */
const KIND: Record<CardSource, string> = {
  question: 'Hermes has a question', approval: 'Hermes needs your OK', cron: 'A scheduled job needs you', event: 'Something needs you', pa: 'Your PA has a suggestion', custom: 'Something needs you',
};

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }
export interface SendOptions { ttl: number; urgency: 'normal' | 'high'; topic: string }
/** Resolves when the push service accepted it; rejects with `statusCode` when it answered otherwise. */
export type Sender = (sub: Subscription, payload: string, opts: SendOptions) => Promise<unknown>;
interface VapidKeys { publicKey: string; privateKey: string }
interface Deps { send?: Sender; now?: () => number; later?: (fn: () => void, ms: number) => void; keys?: VapidKeys }
interface Alert { title: string; body: string; url: string; tag: string; urgent: boolean; ttl: number; /** Checked before a retry, so an answered card is not announced. */ still?: () => boolean }
interface Held { tag: string; title: string; body: string; url: string; private_body: string | null; at: number }

/** Card bodies escape outside text for the screen; an alert is plain text. */
const plainMd = (s: string) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
const oops = (e: unknown) => console.error('[push]', (e as Error).message);

function loadKeys(): VapidKeys {
  const file = path.join(DATA_DIR, 'keys', 'vapid.json');
  // Exclusive create, and never overwritten: new keys would silently orphan every subscribed phone.
  if (!fs.existsSync(file)) { try { fs.writeFileSync(file, JSON.stringify(generateVAPIDKeys()), { flag: 'wx', mode: 0o600 }); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; } }
  const k = JSON.parse(fs.readFileSync(file, 'utf8')) as VapidKeys;
  if (!k.publicKey || !k.privateKey) throw new Error(`The alert keys in ${file} are damaged. Restore that file from a backup.`);
  return k;
}

function webPushSender(keys: VapidKeys): Sender {
  const subject = PUBLIC_ORIGIN.startsWith('https:') ? PUBLIC_ORIGIN : 'https://hermes-pwa.invalid';
  // Apple asks senders not to sign a new token more than once an hour.
  const signed = new Map<string, { header: string; until: number }>();
  return (sub, payload, o) => {
    const aud = new URL(sub.endpoint).origin;
    let s = signed.get(aud);
    if (!s || s.until < Date.now()) {
      s = { header: getVapidHeaders(aud, subject, keys.publicKey, keys.privateKey, 'aes128gcm', Math.floor(Date.now() / 1000) + 12 * 3600).Authorization, until: Date.now() + 6 * HOUR };
      signed.set(aud, s);
    }
    return sendNotification(sub, payload, { TTL: o.ttl, urgency: o.urgency, topic: o.topic, timeout: 10 * SEC, headers: { Authorization: s.header } });
  };
}

export function createPush(db: DatabaseSync, bus: Bus, settings: Ctx['settings'], deps: Deps = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS held_alerts(tag TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL, private_body TEXT, at INTEGER NOT NULL)');
  try { db.exec('ALTER TABLE push_subs ADD COLUMN arrived_at INTEGER'); } catch { /* already there */ }
  const keys = deps.keys ?? loadKeys();
  const send = deps.send ?? webPushSender(keys);
  const now = deps.now ?? Date.now;
  const later = deps.later ?? ((fn: () => void, ms: number) => { setTimeout(fn, ms).unref(); });
  let cards: CardsApi | null = null;
  /** When each device last said that an alert got there. A push service can take one and still seem not to have answered. */
  const landed = new Map<string, number>();
  const note = (...words: unknown[]) => console.log('[push]', new Date(now()).toISOString().slice(0, 19), ...words);

  const q = {
    subs: db.prepare('SELECT s.* FROM push_subs s JOIN devices d ON d.id=s.device_id WHERE s.dead_at IS NULL AND d.revoked_at IS NULL'),
    sub: db.prepare('SELECT s.* FROM push_subs s JOIN devices d ON d.id=s.device_id WHERE s.id=? AND s.dead_at IS NULL AND d.revoked_at IS NULL'),
    ok: db.prepare('UPDATE push_subs SET last_ok_at=?, last_error=NULL WHERE id=?'),
    bad: db.prepare('UPDATE push_subs SET last_error=?, dead_at=? WHERE id=?'),
    alert: db.prepare('SELECT count, next_at FROM alerts WHERE card_id=?'),
    put: db.prepare('INSERT INTO alerts(card_id,count,next_at,last_at) VALUES(?,?,?,?) ON CONFLICT(card_id) DO UPDATE SET count=excluded.count, next_at=excluded.next_at, last_at=coalesce(excluded.last_at, last_at)'),
    stop: db.prepare('UPDATE alerts SET next_at=NULL WHERE card_id=?'),
    due: db.prepare('SELECT card_id, count, next_at FROM alerts WHERE next_at<=? ORDER BY next_at'),
    mark: db.prepare("SELECT value FROM kv WHERE key='sources.since'"),
    prefs: db.prepare('SELECT name, muted, read_at FROM topic_prefs WHERE topic_id=?'),
  };

  // ---- words --------------------------------------------------------------
  const names = new Map<string, string>();
  bus.on((e) => { if (e.type === 'topics') for (const t of e.topics as Topic[]) names.set(t.id, t.name); });
  const prefs = (id: string) => q.prefs.get(id) as { name: string | null; muted: number; read_at: number } | undefined;
  const topicName = (id: string | null) => (id && (prefs(id)?.name || names.get(id))) || 'Hermes';
  const topicOf = (url: string) => { const m = /^\/t\/([^/?#]+)/.exec(url); try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; } };
  const muted = (id: string | null) => !!id && !!prefs(id)?.muted;
  const badge = () => cards?.open().filter(holds).length ?? 0;
  const unique = (list: string[]) => [...new Set(list)];

  function quiet(): boolean {
    const { quietFrom: a, quietTo: b } = settings.get();
    if (!a || !b || a === b) return false;
    const d = new Date(now());
    const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return a < b ? t >= a && t < b : t >= a || t < b;
  }

  // ---- delivery -----------------------------------------------------------
  function payload(a: Alert): string {
    const title = preview(a.title, 120) || 'Hermes'; const text = preview(a.body, 300) || 'Open to see it'; const count = badge();
    return JSON.stringify({
      // Safari shows this part by itself. It reads the badge from the top level; older drafts had it inside. `mutable` lets the service worker clear the earlier alert first.
      web_push: 8030, app_badge: count, mutable: true,
      notification: { title, body: text, navigate: new URL(a.url, PUBLIC_ORIGIN).href, silent: false, app_badge: String(count), mutable: true, tag: a.tag },
      // The service worker reads these.
      title, body: text, tag: a.tag, url: a.url, badge: count, urgent: a.urgent,
    });
  }
  async function post(subId: string, a: Alert, data: string, attempt = 0, began = now()): Promise<boolean> {
    const s = q.sub.get(subId) as { id: string; device_id: string; endpoint: string; p256dh: string; auth: string } | undefined;
    if (!s) return false;
    if (attempt && (landed.get(`${s.device_id} ${a.tag}`) ?? 0) >= began) { q.ok.run(now(), s.id); note('already there, not sent again', a.tag.slice(0, 60)); return true; }
    try {
      await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, { ttl: Math.ceil(a.ttl / SEC), urgency: a.urgent ? 'high' : 'normal', topic: createHash('sha256').update(a.tag).digest('base64url').slice(0, 32) });
      q.ok.run(now(), s.id); if (attempt) note('sent on try', attempt + 1, a.tag.slice(0, 60));
      return true;
    } catch (e) {
      const { statusCode: code, body: answer } = e as { statusCode?: number; body?: string };
      const dead = code === 404 || code === 410;
      const reason = /"reason"\s*:\s*"(\w+)"/.exec(answer ?? '')?.[1];
      const words = dead ? 'This device stopped taking alerts. Turn alerts on again there.' : code ? `The push service refused the alert (${reason ?? code})` : 'The computer could not reach the push service';
      q.bad.run(words, dead ? now() : null, s.id);
      if (!dead && attempt < RETRIES.length) later(() => { if (!a.still || a.still()) post(subId, a, data, attempt + 1, began).catch(oops); }, RETRIES[attempt]);
      return false;
    }
  }
  /** Resolves after the first try on every device. Retries carry on behind it. */
  async function deliver(a: Alert): Promise<number> {
    try {
      const data = payload(a);
      const sent = await Promise.all((q.subs.all() as { id: string }[]).map((s) => post(s.id, a, data)));
      return sent.filter(Boolean).length;
    } catch (e) { oops(e); return 0; }
  }

  async function notify(n: Parameters<PushApi['notify']>[0]): Promise<number> {
    try {
      const topic = topicOf(n.url);
      if (!n.urgent && muted(topic)) return 0;
      if (!n.urgent && quiet()) {
        db.prepare('INSERT OR REPLACE INTO held_alerts(tag,title,body,url,private_body,at) VALUES(?,?,?,?,?,?)').run(n.tag, n.title, n.body, n.url, n.privateBody ?? null, now());
        return 0;
      }
      return await deliver({ ...worded(n.title, n.body, n.url, n.privateBody ?? null), url: n.url, tag: n.tag, urgent: !!n.urgent, ttl: 12 * HOUR });
    } catch (e) { oops(e); return 0; }
  }
  /** With previews off, the caller's title may carry someone's name, so only the topic is named. */
  const worded = (title: string, text: string, url: string, hidden: string | null) => (settings.get().previews ? { title, body: text } : { title: topicName(topicOf(url)), body: hidden || 'Open to see it' });

  /** What quiet hours held back, as one alert. Replies read in the meantime are dropped. */
  function releaseHeld(): Promise<number> | null {
    const rows = db.prepare('SELECT * FROM held_alerts ORDER BY at').all() as unknown as Held[];
    if (!rows.length) return null;
    db.exec('DELETE FROM held_alerts');
    const news = rows.filter((r) => { const t = topicOf(r.url); return !muted(t) && !(t && (prefs(t)?.read_at ?? 0) >= r.at); });
    if (!news.length) return null;
    const one = news[0];
    if (news.length === 1) return deliver({ ...worded(one.title, one.body, one.url, one.private_body), url: one.url, tag: one.tag, urgent: false, ttl: 12 * HOUR });
    const lines = unique(news.map((r) => (settings.get().previews ? r.title : topicName(topicOf(r.url)))));
    return deliver({ title: `${news.length} updates from quiet hours`, body: lines.join(', '), url: '/', tag: 'held', urgent: false, ttl: 12 * HOUR });
  }

  // ---- the ladder ---------------------------------------------------------
  /** `sent` alerts have gone out. Rungs count from the first alert; after the last one its value is the interval. */
  function gapAfter(sent: number): number | null {
    const rungs = unique(settings.get().ladder.map(String)).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
    if (!rungs.length) return null;
    return (sent <= rungs.length ? rungs[sent - 1] - (rungs[sent - 2] ?? 0) : rungs[rungs.length - 1]) * MIN;
  }
  const snoozed = (c: Card) => !!c.snoozedUntil && c.snoozedUntil > now() && isOpen({ ...c, snoozedUntil: null });
  /** A suggestion holds nothing up, so it is said once. */
  const nextGap = (c: Card, sent: number) => (c.source === 'pa' ? null : gapAfter(sent));
  const cardUrl = (c: Card) => `${c.source === 'pa' ? '/pa' : c.topicId ? `/t/${encodeURIComponent(c.topicId)}` : '/inbox'}?card=${encodeURIComponent(c.id)}`;

  let gathering = false;
  /** Snoozes already announced as over. Mute and quiet hours hold back the alert, not the card on screen. */
  const woken = new Set<string>();
  function soon() {
    if (gathering) return;
    gathering = true;
    later(() => { gathering = false; tick().catch(oops); }, GATHER);
  }

  function opened(card: Card): void {
    if (!isOpen(card, now())) return;
    const known = q.alert.get(card.id) as { count: number } | undefined;
    if (known) {
      // Back again after a failed press or a hand-lifted snooze: someone was just looking at it, so start with the first repeat.
      const gap = nextGap(card, 1);
      q.put.run(card.id, 1, gap && now() + gap, null);
      return;
    }
    // What Hermes already held when the app first started is listed without an alert. Anything later is news, however long the app was down.
    const news = card.createdAt > Number((q.mark.get() as { value: string } | undefined)?.value ?? 0);
    q.put.run(card.id, 0, news ? now() : null, null);
    if (news) soon();
  }

  function settled(card: Card): void {
    // A snoozed card arrives here too. Nothing else wakes it, so its next alert is the end of the snooze.
    if (snoozed(card)) q.put.run(card.id, 0, card.snoozedUntil, null);
    else q.stop.run(card.id);
  }

  /** Sends whatever is due. State is written before sending: after a crash a late repeat beats a double. */
  async function tick(): Promise<number> {
    if (!cards) return 0;
    const t = now(); const still = quiet();
    const jobs: Promise<number>[] = [];
    if (!still) { const held = releaseHeld(); if (held) jobs.push(held); }
    const ready: { card: Card; count: number }[] = []; let early = true; let woke = false;
    for (const r of q.due.all(t + LOOK_AHEAD) as { card_id: string; count: number; next_at: number }[]) {
      if (r.next_at > t && !r.count) continue;
      const card = cards.get(r.card_id);
      if (!card || !isOpen(card, t)) { if (card && snoozed(card)) q.put.run(r.card_id, 0, card.snoozedUntil, null); else if (r.next_at <= t) q.stop.run(r.card_id); continue; }
      const nap = `${card.id}:${card.snoozedUntil}`;
      if (!r.count && card.snoozedUntil && !woken.has(nap)) { woken.add(nap); woke = true; bus.emit({ type: 'card', card }); }
      // Left due rather than moved, so lifting mute or quiet hours takes effect at once.
      if (muted(card.topicId) && card.source !== 'approval' && !isReminder(card)) continue;
      if (still && !(r.count === 0 && (URGENT.has(card.source) || card.urgent || isReminder(card)))) continue;
      if (r.next_at <= t) early = false;
      ready.push({ card, count: r.count });
    }
    if (woke) bus.emit({ type: 'badge', open: cards.open().length });
    // Repeats due in a moment join an alert that is going out anyway; they do not cause one.
    if (ready.length && !early) {
      let gap = 15 * MIN;
      for (const { card, count } of ready) { const g = nextGap(card, count + 1); q.put.run(card.id, count + 1, g && t + g, t); gap = Math.max(gap, g ?? 12 * HOUR); }
      const ids = ready.map((r) => r.card.id);
      // The next repeat replaces an undelivered one, so nothing needs to outlive it, except overnight.
      jobs.push(deliver({ ...cardWords(ready), urgent: true, ttl: still ? 12 * HOUR : gap, still: () => ids.some((id) => { const c = cards!.get(id); return !!c && isOpen(c, now()); }) }));
    }
    return (await Promise.all(jobs)).reduce((a, b) => a + b, 0);
  }

  function cardWords(ready: { card: Card; count: number }[]): Pick<Alert, 'title' | 'body' | 'url' | 'tag'> {
    const { previews } = settings.get();
    const asks = ready.filter((r) => holds(r.card)).length; const tips = ready.length - asks; const some = `${tips} ${tips === 1 ? 'suggestion' : 'suggestions'} from your PA`;
    if (ready.length > 1) return { title: !asks ? some : tips ? `${asks} ${asks === 1 ? 'thing needs' : 'things need'} you, and ${some}` : `${asks} things need you`, body: (previews ? ready.map((r) => r.card.title) : unique(ready.map((r) => topicName(r.card.topicId)))).slice(0, 4).join(', '), url: asks ? '/inbox' : '/pa', tag: 'cards' };
    const { card, count } = ready[0];
    const again = count ? 'Still waiting: ' : '';
    return { title: topicName(card.topicId), body: again + (previews ? [card.title, preview(plainMd(card.body), 260)].filter(Boolean).join('. ') : isReminder(card) ? 'A reminder you set' : KIND[card.source] ?? 'Something needs you'), url: cardUrl(card), tag: `card:${card.id}` };
  }

  // ---- routes -------------------------------------------------------------
  function register(app: Hono<Env>) {
    app.post('/api/push/subscribe', async (c) => {
      const s = (await body(c)).subscription; const endpoint = String(s?.endpoint ?? ''); const p256dh = String(s?.keys?.p256dh ?? ''); const auth = String(s?.keys?.auth ?? '');
      if (!knownService(endpoint) || Buffer.from(p256dh, 'base64url').length !== 65 || Buffer.from(auth, 'base64url').length !== 16) throw new HttpError(400, 'This browser gave an alert address the app cannot use', 'bad_subscription');
      const device = c.var.device.id;
      // One install has one live subscription. A second one would alert twice.
      db.prepare('DELETE FROM push_subs WHERE device_id=? AND endpoint<>?').run(device, endpoint);
      db.prepare('INSERT INTO push_subs(id,device_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET device_id=excluded.device_id, p256dh=excluded.p256dh, auth=excluded.auth, dead_at=NULL, last_error=NULL').run(randomUUID(), device, endpoint, p256dh, auth, now());
      return c.json({ ok: true });
    });
    app.post('/api/push/unsubscribe', async (c) => {
      db.prepare('DELETE FROM push_subs WHERE endpoint=? AND device_id=?').run(String((await body(c)).endpoint ?? ''), c.var.device.id);
      return c.json({ ok: true });
    });
    // The service worker on the device says so itself. The push service only ever says it took the alert.
    app.post('/api/push/arrived', async (c) => {
      const b = await body(c); const device = c.var.device;
      db.prepare('UPDATE push_subs SET arrived_at=? WHERE device_id=?').run(now(), device.id);
      landed.set(`${device.id} ${String(b.tag ?? '')}`, now()); if (landed.size > 300) landed.delete(landed.keys().next().value!);
      note('arrived on', device.name, String(b.tag ?? '').slice(0, 60), '· showing', Array.isArray(b.showing) ? b.showing.length : 0);
      return c.json({ ok: true });
    });
    app.post('/api/push/test', async (c) => c.json({ sent: await deliver({ title: 'Alerts are working', body: 'Hermes can reach you here', url: '/', tag: 'test', urgent: true, ttl: 5 * MIN }) }));
    app.get('/api/push/status', (c) => {
      const live = q.subs.all() as { last_ok_at: number | null; last_error: string | null }[];
      const last = db.prepare('SELECT max(last_ok_at) at FROM push_subs').get() as { at: number | null };
      const error = live.find((s) => s.last_error) ?? (live.length ? undefined : db.prepare('SELECT last_error FROM push_subs WHERE dead_at IS NOT NULL ORDER BY dead_at DESC').get() as { last_error: string | null } | undefined);
      const waiting = (cards?.open() ?? []).filter((x) => (q.alert.get(x.id) as { next_at: number | null } | undefined)?.next_at != null).length;
      return c.json({ subscribed: live.length, lastOkAt: last.at, arrivedAt: (db.prepare('SELECT arrived_at at FROM push_subs WHERE device_id=?').get(c.var.device.id) as { at: number | null } | undefined)?.at ?? null, lastError: error?.last_error ?? null, waiting });
    });
    setInterval(() => { tick().catch(oops); }, 5 * SEC).unref();
  }

  return { notify, vapidKey: () => keys.publicKey, opened, settled, bindCards(c: CardsApi) { cards = c; }, register, tick };
}

/** The computer posts to this address, so it must be a real push service and nothing on the local network. */
function knownService(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && /(^|\.)(push\.apple\.com|googleapis\.com|google\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}
