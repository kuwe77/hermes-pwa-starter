import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import type { Env } from '../server/ctx.ts';

process.env.HERMES_PWA_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-auth-'));
process.env.HERMES_PWA_ORIGIN = 'https://mac.example.ts.net:8447';
process.env.HERMES_PWA_PORT = '9140';
const { createAuth, newPairingCode } = await import('../server/auth.ts');
const { openStore } = await import('../server/db.ts');
const { HttpError } = await import('../server/cards.ts');

const SITE = 'https://mac.example.ts.net:8447';
const LOCAL = 'http://localhost:9140';
const MIN = 60_000;

function setup(login = 'sam@example.com') {
  const db = openStore(':memory:');
  let t = 1_800_000_000_000; const audits: string[] = []; const joined: string[] = [];
  const auth = createAuth(db, (_d, a, detail) => { audits.push(`${a} ${detail ?? ''}`); }, { now: () => t, login, joined: (n) => joined.push(n) });
  const app = new Hono<Env>();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code }, e.status as 400) : c.json({ error: String(e), code: 'internal' }, 500)));
  auth.register(app);
  app.use('/api/*', auth.guard);
  app.get('/api/me', (c) => c.json(auth.describe(c.var.device)));
  app.post('/api/thing', (c) => c.json({ ok: true }));
  app.get('/api/live', () => new Response(new ReadableStream({ start(s) { s.enqueue(new TextEncoder().encode('data: hi\n\n')); } }), { headers: { 'content-type': 'text/event-stream' } }));
  const call = async (method: string, url: string, o: { site?: string; cookie?: string; json?: unknown; headers?: Record<string, string>; origin?: string | null } = {}) => {
    const site = o.site ?? SITE; const origin = o.origin === undefined ? site : o.origin;
    const r = await app.request(site + url, { method, headers: { host: new URL(site).host, ...(origin && method !== 'GET' ? { origin } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.json ? { 'content-type': 'application/json' } : {}), ...o.headers }, body: o.json ? JSON.stringify(o.json) : undefined });
    const set = r.headers.get('set-cookie');
    return { r, status: r.status, set, cookie: set?.split(';')[0], json: r.headers.get('content-type')?.includes('json') ? await r.json() as any : null };
  };
  const pair = async (name = 'iPhone', site = SITE) => (await call('POST', '/api/auth/pair', { site, json: { code: newPairingCode(db, t), name } })).cookie!;
  return { db, auth, call, pair, audits, joined, now: () => t, advance(ms: number) { t += ms; } };
}

test('pairing sets a hardened cookie and stores only its hash', async () => {
  const x = setup();
  const code = newPairingCode(x.db, x.now());
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{8}$/);
  const typed = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
  const p = await x.call('POST', '/api/auth/pair', { json: { code: typed, name: ' My iPhone ' } });
  assert.deepEqual(p.json, { ok: true });
  for (const part of [/^hermes_pwa=[\w-]{43};/, /HttpOnly/, /Secure/, /SameSite=Strict/, /Path=\//, /Max-Age=34560000/]) assert.match(p.set!, part);
  const row = x.db.prepare('SELECT * FROM devices').get() as any;
  const token = p.cookie!.split('=')[1];
  assert.equal(row.token_hash, createHash('sha256').update(token).digest('hex'));
  assert.ok(!JSON.stringify(x.db.prepare('SELECT * FROM pairing').all()).includes(code));
  assert.ok(!x.audits.join().includes(code));
  const me = await x.call('GET', '/api/me', { cookie: p.cookie });
  assert.equal(me.json.name, 'My iPhone'); assert.equal(me.json.current, true); assert.equal(me.json.passkey, false);
});

test('a code works once, runs out, and is replaced by a newer one', async () => {
  const x = setup();
  const code = newPairingCode(x.db, x.now());
  assert.equal((await x.call('POST', '/api/auth/pair', { json: { code } })).status, 200);
  assert.equal((await x.call('POST', '/api/auth/pair', { json: { code } })).status, 400);
  const late = newPairingCode(x.db, x.now()); x.advance(10 * MIN);
  assert.equal((await x.call('POST', '/api/auth/pair', { json: { code: late } })).json.code, 'bad_code');
  const a = newPairingCode(x.db, x.now()); newPairingCode(x.db, x.now());
  assert.equal((await x.call('POST', '/api/auth/pair', { json: { code: a } })).status, 400);
});

test('wrong codes are limited globally, then allowed again', async () => {
  const x = setup();
  for (let i = 0; i < 10; i++) assert.equal((await x.call('POST', '/api/auth/pair', { json: { code: 'WRONG' + i } })).status, 400);
  assert.equal((await x.call('POST', '/api/auth/pair', { json: { code: newPairingCode(x.db, x.now()) } })).status, 429);
  x.advance(10 * MIN + 1);
  assert.ok(await x.pair());
});

test('all auth routes share a rate limit', async () => {
  const x = setup(); let last = 0;
  for (let i = 0; i < 121; i++) last = (await x.call('POST', '/api/auth/passkey/login/options')).status;
  assert.equal(last, 429);
});

test('host and origin rules', async () => {
  const x = setup(); const cookie = await x.pair();
  const get = (headers: Record<string, string>) => x.call('GET', '/api/me', { cookie, headers });
  assert.equal((await get({ host: 'evil.example' })).json.code, 'bad_host');
  assert.equal((await get({ host: 'mac.example.ts.net:8443' })).status, 403);
  assert.equal((await get({ 'sec-fetch-site': 'cross-site' })).json.code, 'bad_origin');
  assert.equal((await get({ 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await get({ 'sec-fetch-site': 'same-origin' })).status, 200);
  assert.equal((await get({ 'sec-fetch-site': 'none' })).status, 200);
  assert.equal((await x.call('POST', '/api/thing', { cookie })).status, 200);
  assert.equal((await x.call('POST', '/api/thing', { cookie, origin: null })).status, 403);
  assert.equal((await x.call('POST', '/api/thing', { cookie, origin: 'null' })).status, 403);
  assert.equal((await x.call('POST', '/api/thing', { cookie, origin: 'https://mac.example.ts.net:8443' })).status, 403);
  assert.equal((await x.call('POST', '/api/auth/pair', { origin: null, json: { code: 'x' } })).status, 403);
});

test('no session, no entry; the tailnet header is only a hint', async () => {
  const x = setup(); const headers = { 'tailscale-user-login': 'someone@example.com' };
  assert.equal((await x.call('GET', '/api/me', { headers })).json.code, 'signed_out');
  assert.equal((await x.call('GET', '/api/devices')).status, 401);
  assert.equal((await x.call('GET', '/api/me', { cookie: 'hermes_pwa=guess' })).status, 401);
  assert.deepEqual((await x.call('GET', '/api/auth/state', { headers })).json, { signedIn: false, passkeys: false, tailscale: 'other' });
});

test('localhost gets a cookie without Secure', async () => {
  const x = setup();
  const p = await x.call('POST', '/api/auth/pair', { site: LOCAL, json: { code: newPairingCode(x.db, x.now()) }, headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)' } });
  assert.equal(p.status, 200); assert.doesNotMatch(p.set!, /Secure/);
  assert.equal((x.db.prepare('SELECT name FROM devices').get() as any).name, 'iPhone');
});

test('last seen is written at most once a minute and renews the cookie', async () => {
  const x = setup(); const cookie = await x.pair(); const start = x.now();
  const seen = () => (x.db.prepare('SELECT last_seen_at s FROM devices').get() as any).s;
  x.advance(30_000);
  assert.equal((await x.call('GET', '/api/me', { cookie })).set, null); assert.equal(seen(), start);
  x.advance(31_000);
  assert.match((await x.call('GET', '/api/me', { cookie })).set!, /^hermes_pwa=/); assert.equal(seen(), x.now());
  x.advance(401 * 24 * 60 * MIN);
  assert.equal((await x.call('GET', '/api/me', { cookie })).status, 401);
});

test('removing a device ends its session, its alerts and its open live stream', async () => {
  const x = setup(); const phone = await x.pair('Phone'); const mac = await x.pair('Mac');
  const id = (await x.call('GET', '/api/me', { cookie: phone })).json.id;
  x.db.prepare("INSERT INTO push_subs(id,device_id,endpoint,p256dh,auth,created_at) VALUES('s',?,'e','p','a',0)").run(id);
  assert.equal((await x.call('GET', '/api/me', { cookie: phone })).json.push, true);
  const reader = (await x.call('GET', '/api/live', { cookie: phone })).r.body!.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /hi/);
  const next = reader.read();
  assert.equal((await x.call('DELETE', `/api/devices/${id}`, { cookie: mac })).status, 200);
  assert.equal((await next).done, true);
  assert.equal((await x.call('GET', '/api/me', { cookie: phone })).status, 401);
  assert.deepEqual((await x.call('GET', '/api/devices', { cookie: mac })).json.map((d: any) => [d.name, d.current]), [['Mac', true]]);
  assert.equal((x.db.prepare('SELECT count(*) n FROM push_subs').get() as any).n, 0);
  assert.equal((await x.call('DELETE', `/api/devices/${id}`, { cookie: mac })).status, 404);
});

test('a live stream still tells its source when the reader leaves', async () => {
  const x = setup(); const cookie = await x.pair(); let gone = false;
  const app = new Hono<Env>(); app.use('*', x.auth.guard);
  app.get('/api/live', () => new Response(new ReadableStream({ cancel() { gone = true; } }), { headers: { 'content-type': 'text/event-stream' } }));
  const r = await app.request(`${SITE}/api/live`, { headers: { host: 'mac.example.ts.net:8447', cookie } });
  await r.body!.cancel(); await new Promise((f) => setTimeout(f, 5));
  assert.equal(gone, true);
  gone = false;
  const again = await app.request(`${SITE}/api/live`, { headers: { host: 'mac.example.ts.net:8447', cookie } });
  await x.call('POST', '/api/auth/signout', { cookie }); await new Promise((f) => setTimeout(f, 5));
  assert.equal(gone, true); assert.equal((await again.body!.getReader().read()).done, true);
});

test('sign out clears the cookie and the session', async () => {
  const x = setup(); const cookie = await x.pair();
  const out = await x.call('POST', '/api/auth/signout', { cookie });
  assert.match(out.set!, /^hermes_pwa=;.*Max-Age=0/);
  assert.equal((await x.call('GET', '/api/me', { cookie })).status, 401);
});

/** Enough of an authenticator to exercise the real verification code. */
function softKey(rp: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }); const id = randomBytes(16); let counter = 0;
  const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
  const client = (type: string, challenge: string, origin: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authData = (flags: number, extra = Buffer.alloc(0)) => { const n = Buffer.alloc(4); n.writeUInt32BE(++counter); return Buffer.concat([createHash('sha256').update(rp).digest(), Buffer.from([flags]), n, extra]); };
  const wrap = (response: object) => ({ id: b64(id), rawId: b64(id), type: 'public-key', clientExtensionResults: {}, response });
  return {
    create(challenge: string, origin: string) {
      const cose = isoCBOR.encode(new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))]]) as any);
      const data = authData(0x45, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, Buffer.from(cose)]));
      const attestation = isoCBOR.encode(new Map<string, any>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(data)]]) as any);
      return wrap({ clientDataJSON: b64(client('webauthn.create', challenge, origin)), attestationObject: b64(attestation), transports: ['internal'] });
    },
    get(challenge: string, origin: string, flags = 0x05) {
      const c = client('webauthn.get', challenge, origin); const data = authData(flags);
      return wrap({ clientDataJSON: b64(c), authenticatorData: b64(data), signature: b64(sign('sha256', Buffer.concat([data, createHash('sha256').update(c).digest()]), privateKey)) });
    },
  };
}

test('a passkey can be added, sign in, confirm, and die with its device', async () => {
  const x = setup(); const cookie = await x.pair('Phone'); const key = softKey('mac.example.ts.net');
  assert.equal((await x.call('POST', '/api/auth/passkey/register/options')).status, 401);
  const reg = (await x.call('POST', '/api/auth/passkey/register/options', { cookie })).json;
  assert.equal(reg.rp.id, 'mac.example.ts.net'); assert.equal(reg.authenticatorSelection.residentKey, 'required');
  assert.equal((await x.call('POST', '/api/auth/passkey/register/verify', { cookie, json: key.create(reg.challenge, 'https://mac.example.ts.net:8443') })).status, 400, 'wrong port');
  const reg2 = (await x.call('POST', '/api/auth/passkey/register/options', { cookie })).json;
  assert.equal((await x.call('POST', '/api/auth/passkey/register/verify', { cookie, json: key.create(reg2.challenge, SITE) })).status, 200);
  const me = (await x.call('GET', '/api/me', { cookie })).json;
  assert.equal(me.passkey, true); assert.equal((await x.call('GET', '/api/auth/state')).json.passkeys, true);

  const ask = async () => (await x.call('POST', '/api/auth/passkey/login/options')).json.challenge as string;
  const verify = (json: object, c?: string) => x.call('POST', '/api/auth/passkey/login/verify', { json, cookie: c });
  const challenge = await ask(); const proof = key.get(challenge, SITE);
  const login = await verify({ credential: proof, name: 'iPad' });
  assert.equal(login.status, 200);
  assert.equal((await x.call('GET', '/api/me', { cookie: login.cookie })).json.name, 'iPad');
  assert.equal((await verify(proof)).status, 400, 'a challenge works once');
  assert.equal((await verify(key.get(challenge, SITE))).status, 400, 'even with a new signature');
  assert.equal((await verify(key.get(await ask(), SITE, 0x01))).status, 400, 'needs Face ID or passcode');
  assert.equal((await verify({ ...key.get(await ask(), SITE), id: 'nope' })).json.code, 'unknown_passkey');
  const old = await ask(); x.advance(5 * MIN);
  assert.equal((await verify(key.get(old, SITE))).status, 400, 'a challenge runs out');

  const before = (x.db.prepare('SELECT count(*) n FROM devices').get() as any).n;
  const again = await verify(key.get(await ask(), SITE), cookie);
  assert.equal(again.status, 200); assert.equal((x.db.prepare('SELECT count(*) n FROM devices').get() as any).n, before);
  assert.equal((x.db.prepare('SELECT fresh_at f FROM devices WHERE id=?').get(me.id) as any).f, x.now());

  await x.call('POST', '/api/auth/signout', { cookie });
  assert.equal((await x.call('GET', '/api/auth/state')).json.passkeys, true, 'signing out keeps it');
  const back = await verify(key.get(await ask(), SITE));
  assert.equal(back.status, 200);
  const backId = (await x.call('GET', '/api/me', { cookie: back.cookie })).json.id;
  await x.call('DELETE', `/api/devices/${backId}`, { cookie: login.cookie });
  assert.equal((await verify(key.get(await ask(), SITE))).json.code, 'unknown_passkey', 'removing the device drops it');
});

const as = (who: string) => ({ headers: { 'tailscale-user-login': who }, json: { name: 'iPhone' } });
test('the Tailscale account of the computer signs in with one tap, and the other devices hear of it once', async () => {
  const x = setup();
  assert.equal((await x.call('GET', '/api/auth/state', { headers: { 'tailscale-user-login': 'sam@example.com' } })).json.tailscale, 'owner');
  const p = await x.call('POST', '/api/auth/tailscale', as('sam@example.com')); assert.deepEqual([p.status, p.json], [200, { ok: true }]);
  for (const part of [/HttpOnly/, /Secure/, /SameSite=Strict/]) assert.match(p.set!, part);
  assert.equal((await x.call('GET', '/api/me', { cookie: p.cookie })).json.name, 'iPhone'); assert.deepEqual(x.joined, ['iPhone']);
  const again = await x.call('POST', '/api/auth/tailscale', { ...as('sam@example.com'), cookie: p.cookie }); assert.equal(again.status, 200); assert.equal(again.cookie, undefined, 'the same device, not a second one'); assert.equal(x.joined.length, 1);
});
test('nobody else gets in that way: another account, a shared or tagged device, another address, another site', async () => {
  const x = setup(); const no = async (o: Parameters<typeof x.call>[2], code: string) => { const r = await x.call('POST', '/api/auth/tailscale', o); assert.deepEqual([r.status, r.json.code, r.set], [403, code, null]); };
  for (const who of ['eve@example.com', 'SAM@example.com', 'sam@example.com, eve@example.com', 'sam@example.co', '']) await no(as(who), 'other_account');
  await no({ json: {} }, 'other_account'); await no({ ...as('sam@example.com'), site: LOCAL }, 'bad_origin');
  for (const origin of ['http://localhost:5199', LOCAL, 'https://mac.example.ts.net', 'https://evil.example', null]) await no({ ...as('sam@example.com'), origin }, 'bad_origin');
  await no({ ...as('sam@example.com'), headers: { 'tailscale-user-login': 'sam@example.com', host: 'evil.example' } }, 'bad_host');
  assert.equal((await x.call('GET', '/api/me', { headers: { 'tailscale-user-login': 'sam@example.com' } })).status, 401, 'the account alone opens nothing without signing in');
  assert.equal((x.db.prepare('SELECT count(*) n FROM devices').get() as any).n, 0); assert.deepEqual(x.joined, []);
});
test('turned off, or on a computer that belongs to nobody, only a code works', async () => {
  const x = setup(''); assert.equal((await x.call('GET', '/api/auth/state', { headers: { 'tailscale-user-login': 'sam@example.com' } })).json.tailscale, null);
  for (const who of ['sam@example.com', '']) assert.equal((await x.call('POST', '/api/auth/tailscale', as(who))).status, 403); assert.ok(await x.pair());
});
test('a code still signs in a device that is on another account', async () => {
  const x = setup(); const p = await x.call('POST', '/api/auth/pair', { ...as('eve@example.com'), json: { code: newPairingCode(x.db, x.now()) } }); assert.equal(p.status, 200);
});
test('the settings decide: the account is the one the installer wrote down, unless it was turned off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-login-')); const env = { ...process.env, HERMES_PWA_DATA: dir }; delete (env as any).HERMES_PWA_CONFIG;
  const read = () => execFileSync(process.execPath, ['-e', `import(${JSON.stringify(new URL('../server/config.ts', import.meta.url).href)}).then((m)=>console.log(JSON.stringify(m.TAILSCALE_LOGIN)))`], { env, encoding: 'utf8' }).trim();
  const w = (f: string, o: unknown) => fs.writeFileSync(path.join(dir, f), JSON.stringify(o));
  assert.equal(read(), '""'); w('installed.json', { login: 'sam@example.com' }); assert.equal(read(), '"sam@example.com"'); w('config.json', {}); assert.equal(read(), '"sam@example.com"');
  for (const off of [false, 'false', 0, null]) { w('config.json', { tailscaleSignIn: off }); assert.equal(read(), '""', String(off)); }
  w('config.json', {}); w('installed.json', { app: '/x', port: 9140, https: 8447 }); assert.equal(read(), '""', 'installed before this existed'); fs.rmSync(dir, { recursive: true, force: true });
});
