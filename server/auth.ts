import type { Context, Hono, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import type { Device } from '../shared/types.ts';
import type { Ctx, Env } from './ctx.ts';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { createLock } from './lock.ts';
import { ORIGINS, PUBLIC_ORIGIN, TAILSCALE_LOGIN } from './config.ts';

export const COOKIE = 'hermes_pwa';
const MIN = 60_000;
const SESSION_MS = 400 * 24 * 60 * MIN;
const CODE_MS = 10 * MIN;
const CHALLENGE_MS = 5 * MIN;
/** Crockford's set: nothing that looks like something else on a phone. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

type C = Context<Env>;
interface Row { id: string; name: string; created_at: number; last_seen_at: number; fresh_at: number | null; push: number; owns: number; any_key: number }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const siteByHost = new Map([...ORIGINS].map((o) => [new URL(o).host, o]));
const rpOf = (site: string) => new URL(site).hostname;
const originsOf = (site: string) => [...ORIGINS].filter((o) => rpOf(o) === rpOf(site));

/** Accepts what a thumb types: any case, spaces or dashes, O for 0, I or L for 1. */
const normalise = (code: string) => code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');

/** A new one-time code. Any earlier unused code stops working. */
export function newPairingCode(db: DatabaseSync, now = Date.now()): string {
  const code = [...randomBytes(8)].map((b) => ALPHABET[b & 31]).join('');
  db.exec('DELETE FROM pairing WHERE used_at IS NULL');
  db.prepare('INSERT INTO pairing(code_hash,expires_at) VALUES(?,?)').run(sha(code), now + CODE_MS);
  return code;
}

function limiter(max: number, ms: number, now: () => number) {
  let hits: number[] = [];
  const full = () => { hits = hits.filter((t) => t > now() - ms); return hits.length >= max; };
  return { full, hit: () => { hits.push(now()); } };
}

export function createAuth(db: DatabaseSync, audit: Ctx['audit'], deps: { now?: () => number; login?: string; joined?: (device: string) => void } = {}) {
  const now = deps.now ?? Date.now; const login = deps.login ?? TAILSCALE_LOGIN;
  const cols = `d.id, d.name, d.created_at, d.last_seen_at, d.fresh_at,
    EXISTS(SELECT 1 FROM push_subs s WHERE s.device_id=d.id AND s.dead_at IS NULL) push,
    EXISTS(SELECT 1 FROM passkeys p WHERE p.device_id=d.id) owns, EXISTS(SELECT 1 FROM passkeys) any_key`;
  const q = {
    byToken: db.prepare(`SELECT ${cols} FROM devices d WHERE d.token_hash=? AND d.revoked_at IS NULL AND d.last_seen_at>?`),
    byId: db.prepare(`SELECT ${cols} FROM devices d WHERE d.id=? AND d.revoked_at IS NULL`),
    list: db.prepare(`SELECT ${cols} FROM devices d WHERE d.revoked_at IS NULL ORDER BY d.last_seen_at DESC`),
    add: db.prepare('INSERT INTO devices(id,name,token_hash,created_at,last_seen_at,fresh_at) VALUES(?,?,?,?,?,?)'),
    seen: db.prepare('UPDATE devices SET last_seen_at=? WHERE id=?'),
    fresh: db.prepare('UPDATE devices SET fresh_at=? WHERE id=?'),
    revoke: db.prepare('UPDATE devices SET revoked_at=? WHERE id=? AND revoked_at IS NULL'),
    useCode: db.prepare('UPDATE pairing SET used_at=? WHERE code_hash=? AND used_at IS NULL AND expires_at>?'),
    keys: db.prepare('SELECT id, transports FROM passkeys'),
    key: db.prepare('SELECT * FROM passkeys WHERE id=?'),
  };
  // A synced passkey can sign in on a device that did not register it, so a passkey sign-in counts too.
  const toDevice = (r: Row, currentId: string): Device => ({ id: r.id, name: r.name, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === currentId, push: !!r.push, passkey: !!r.owns || (!!r.any_key && r.fresh_at != null) });

  // ---- request boundary ---------------------------------------------------
  /** Returns the allowed origin this request was addressed to. */
  function boundary(c: C): string {
    const site = siteByHost.get((c.req.header('host') ?? '').toLowerCase());
    if (!site) throw new HttpError(403, `Open the app from its own address: ${PUBLIC_ORIGIN}`, 'bad_host');
    const from = c.req.header('sec-fetch-site');
    const write = !['GET', 'HEAD'].includes(c.req.method);
    // Other apps on this hostname differ only by port: they count as same-site and receive the same cookies, so SameSite does not stop them.
    if ((write || from === 'cross-site' || from === 'same-site') && !ORIGINS.has(c.req.header('origin') ?? '')) throw new HttpError(403, 'That request came from another site', 'bad_origin');
    return site;
  }
  /** Whose device is this? Tailscale Serve writes the account on every request it passes on, and takes out whatever the sender wrote there itself. It says nothing about a tagged device.
   *  This holds because the app only listens on this computer (server/index.ts). A program already running on this computer could still write it by hand, so the README says to turn this off on a computer with several users. */
  function tailscale(c: C, site: string): 'owner' | 'other' | null {
    const who = c.req.header('tailscale-user-login');
    return !login || !who || site !== PUBLIC_ORIGIN || !site.startsWith('https:') ? null : who === login ? 'owner' : 'other';
  }
  const current = (c: C): Row | null => {
    const token = getCookie(c, COOKIE);
    return token ? (q.byToken.get(sha(token), now() - SESSION_MS) as Row | undefined) ?? null : null;
  };
  const putCookie = (c: C, site: string, token: string) => setCookie(c, COOKIE, token, { httpOnly: true, secure: site.startsWith('https:'), sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000 });

  const streams = new Map<string, Set<() => void>>();
  const cut = (id: string) => { for (const end of streams.get(id) ?? []) end(); streams.delete(id); };
  const lock = createLock(db, audit, now, cut);
  /** Live streams outlast the check at their start, so removing a device has to cut them. */
  function tether(c: C, deviceId: string) {
    if (!c.res.body || !c.res.headers.get('content-type')?.startsWith('text/event-stream')) return;
    const set = streams.get(deviceId) ?? new Set();
    streams.set(deviceId, set);
    let cut = () => {};
    const drop = () => { set.delete(cut); };
    const through = new TransformStream({ start(t) { set.add(cut = () => t.terminate()); }, flush: drop, cancel: drop } as Transformer);
    c.res = new Response(c.res.body.pipeThrough(through), c.res);
  }

  const guard: MiddlewareHandler<Env> = async (c, next) => {
    const site = boundary(c);
    const row = current(c);
    if (!row) throw new HttpError(401, 'This device is not signed in', 'signed_out');
    if (row.last_seen_at <= now() - MIN) {
      q.seen.run(now(), row.id);
      row.last_seen_at = now();
      putCookie(c, site, getCookie(c, COOKIE)!);
    }
    lock.check(c, row.id);
    c.set('device', toDevice(row, row.id));
    await next();
    tether(c, row.id);
  };

  // ---- sessions -----------------------------------------------------------
  function signIn(c: C, site: string, name: unknown, fresh: boolean): string {
    const token = randomBytes(32).toString('base64url'); const id = randomUUID();
    q.add.run(id, deviceName(name, c.req.header('user-agent') ?? ''), sha(token), now(), now(), fresh ? now() : null);
    putCookie(c, site, token);
    return id;
  }
  function revoke(id: string): boolean {
    if (!q.revoke.run(now(), id).changes) return false;
    db.prepare('DELETE FROM push_subs WHERE device_id=?').run(id);
    lock.drop(id); cut(id);
    return true;
  }

  // ---- passkeys -----------------------------------------------------------
  const challenges = new Map<string, { use: string; until: number }>();
  function remember(challenge: string, use: string) {
    for (const [k, v] of challenges) if (v.until <= now() || challenges.size >= 200) challenges.delete(k);
    challenges.set(challenge, { use, until: now() + CHALLENGE_MS });
  }
  const take = (use: string) => (challenge: string) => { const hit = challenges.get(challenge); challenges.delete(challenge); return !!hit && hit.use === use && hit.until > now(); };
  function passkeyUser(): Uint8Array<ArrayBuffer> {
    db.prepare("INSERT OR IGNORE INTO kv(key,value) VALUES('passkey_user',?)").run(randomBytes(32).toString('base64url'));
    return new Uint8Array(Buffer.from((db.prepare("SELECT value FROM kv WHERE key='passkey_user'").get() as { value: string }).value, 'base64url'));
  }
  const badPasskey = () => new HttpError(400, 'That passkey did not work. Try again.', 'bad_passkey');

  function register(app: Hono<Env>) {
    const wrongCodes = limiter(10, 10 * MIN, now);
    const requests = limiter(120, MIN, now);
    app.use('/api/auth/*', async (c, next) => {
      boundary(c);
      if (requests.full()) throw new HttpError(429, 'Too many tries. Wait a minute.', 'slow_down');
      requests.hit();
      await next();
    });

    app.get('/api/auth/state', (c) => c.json({
      signedIn: !!current(c), passkeys: !!q.keys.get(), tailscale: tailscale(c, boundary(c)),
    }));

    /** One tap for the owner of the Tailscale account this computer is on. */
    app.post('/api/auth/tailscale', async (c) => {
      const site = boundary(c); const b = await body(c);
      // Only the app's own page may ask. boundary() also lets the addresses for development through.
      if (c.req.header('origin') !== PUBLIC_ORIGIN) throw new HttpError(403, 'That request came from another site', 'bad_origin');
      if (tailscale(c, site) !== 'owner') { audit(null, 'tailscale.refused'); throw new HttpError(403, 'This device is not signed in to the same Tailscale account as the computer. Sign in there with the same account, or use a code.', 'other_account'); }
      const here = current(c); const id = here?.id ?? signIn(c, site, b.name, false); audit(id, 'tailscale.login');
      // The same phone counts as a new device in another browser, or once its data is cleared. That must not be a way round a PIN.
      if (!here) lock.inherit(id);
      if (!here) deps.joined?.((q.byId.get(id) as unknown as Row).name);
      return c.json({ ok: true });
    });

    app.post('/api/auth/pair', async (c) => {
      const b = await body(c);
      if (wrongCodes.full()) throw new HttpError(429, 'Too many wrong codes. Wait ten minutes, then ask your Hermes for a new code.', 'slow_down');
      const code = normalise(String(b.code ?? '').slice(0, 40));
      if (!q.useCode.run(now(), sha(code), now()).changes) {
        wrongCodes.hit(); audit(null, 'pair.failed');
        throw new HttpError(400, 'That code is wrong or has run out. Ask your Hermes for a new one in Telegram.', 'bad_code');
      }
      // Already signed in: keep the session, its passkey and its alerts.
      const here = current(c); if (here) lock.forgot(here.id); audit(here?.id ?? signIn(c, boundary(c), b.name, false), 'pair');
      return c.json({ ok: true });
    });

    app.post('/api/auth/passkey/register/options', guard, async (c) => {
      const o = await generateRegistrationOptions({
        rpName: 'Hermes', rpID: rpOf(boundary(c)), userName: 'Hermes', userDisplayName: 'Hermes', userID: passkeyUser(),
        excludeCredentials: (q.keys.all() as { id: string; transports: string | null }[]).map((k) => ({ id: k.id, transports: JSON.parse(k.transports ?? '[]') })),
        authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      });
      remember(o.challenge, `add:${c.var.device.id}`);
      return c.json(o);
    });
    app.post('/api/auth/passkey/register/verify', guard, async (c) => {
      const site = boundary(c); const id = c.var.device.id;
      const r = await verifyRegistrationResponse({ response: credential(await body(c)), expectedChallenge: take(`add:${id}`), expectedOrigin: originsOf(site), expectedRPID: rpOf(site), requireUserVerification: true }).catch(() => null);
      if (!r?.verified) throw badPasskey();
      const k = r.registrationInfo.credential;
      if (q.key.get(k.id)) throw new HttpError(409, 'That passkey is already set up', 'known_passkey');
      db.prepare('INSERT INTO passkeys(id,device_id,public_key,counter,transports,created_at) VALUES(?,?,?,?,?,?)').run(k.id, id, k.publicKey, k.counter, JSON.stringify(k.transports ?? []), now());
      q.fresh.run(now(), id); audit(id, 'passkey.added');
      return c.json({ ok: true });
    });
    app.post('/api/auth/passkey/login/options', async (c) => {
      const o = await generateAuthenticationOptions({ rpID: rpOf(boundary(c)), userVerification: 'required' });
      remember(o.challenge, 'login');
      return c.json(o);
    });
    app.post('/api/auth/passkey/login/verify', async (c) => {
      const site = boundary(c); const b = await body(c); const cred = credential(b);
      const k = q.key.get(String(cred?.id ?? '')) as { id: string; device_id: string; public_key: Uint8Array<ArrayBuffer>; counter: number; transports: string | null } | undefined;
      if (!k) throw new HttpError(400, 'This app does not know that passkey. Sign in another way, then set it up again.', 'unknown_passkey');
      const r = await verifyAuthenticationResponse({ response: cred, expectedChallenge: take('login'), expectedOrigin: originsOf(site), expectedRPID: rpOf(site), requireUserVerification: true, credential: { id: k.id, publicKey: new Uint8Array(k.public_key), counter: k.counter, transports: JSON.parse(k.transports ?? '[]') } }).catch(() => null);
      // Read again after the wait: the passkey may have been removed with its device meanwhile.
      if (!r?.verified || !db.prepare('UPDATE passkeys SET counter=? WHERE id=?').run(r.authenticationInfo.newCounter, k.id).changes) throw badPasskey();
      const here = current(c);
      const id = here?.id ?? signIn(c, site, b.name, true);
      if (here) { q.fresh.run(now(), here.id); lock.forgot(here.id); }
      // A passkey whose device signed out belongs to whoever used it last, so removing that device removes it.
      if (!q.byId.get(k.device_id)) db.prepare('UPDATE passkeys SET device_id=? WHERE id=?').run(id, k.id);
      audit(id, here ? 'passkey.confirmed' : 'passkey.login');
      return c.json({ ok: true });
    });

    app.post('/api/auth/signout', guard, (c) => {
      revoke(c.var.device.id); audit(c.var.device.id, 'signout');
      deleteCookie(c, COOKIE, { path: '/', secure: boundary(c).startsWith('https:') });
      return c.json({ ok: true });
    });
    app.get('/api/devices', guard, (c) => c.json((q.list.all() as unknown as Row[]).map((r) => toDevice(r, c.var.device.id))));
    app.delete('/api/devices/:id', guard, (c) => {
      const id = c.req.param('id');
      if (!revoke(id)) throw new HttpError(404, 'That device is already removed', 'gone');
      // Signing out keeps the passkey for coming back. Removing a device drops its passkey and any left behind by a signed-out device, which no list shows.
      db.exec('DELETE FROM passkeys WHERE device_id NOT IN (SELECT id FROM devices WHERE revoked_at IS NULL)');
      audit(c.var.device.id, 'device.removed', id);
      if (id === c.var.device.id) deleteCookie(c, COOKIE, { path: '/', secure: boundary(c).startsWith('https:') });
      return c.json({ ok: true });
    });
  }

  const describe = (device: Device): Device => { const r = q.byId.get(device.id) as Row | undefined; return r ? toDevice(r, device.id) : device; };
  return { register, guard, describe, lock };
}

/** The browser helper's result, sent bare or as {credential, name}. */
const credential = (b: any) => b.credential ?? b;

function deviceName(name: unknown, ua: string): string {
  const typed = typeof name === 'string' ? name.replace(/\p{Cc}/gu, ' ').trim().slice(0, 60) : '';
  return typed || (/(iPhone|iPad|Android)/.exec(ua)?.[1] ?? (/Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux|X11/.test(ua) ? 'Linux' : 'Device'));
}
