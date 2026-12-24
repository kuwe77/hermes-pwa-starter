/** The whole alert path with nothing pretended but the push service: the app's own sender, a real TLS request, and the checks Apple's server and a phone would make. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createDecipheriv, createECDH, createHash, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import vm from 'node:vm';
import type { Card } from '../shared/types.ts';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-wire-'));
process.env.HERMES_PWA_DATA = root; process.env.HERMES_PWA_ORIGIN = 'https://mac.example.ts.net:8447';
const { createPush } = await import('../server/push.ts'); const { openStore } = await import('../server/db.ts'); const { createBus } = await import('../server/bus.ts');
const { createCards } = await import('../server/cards.ts'); const { DEFAULTS } = await import('../server/settings.ts');
test.after(() => clear(root));
const MIN = 60_000;

/** RFC 8188 and 8291, written out here so the library that encrypts is not the one that checks. */
function decrypt(raw: Buffer, phone: ReturnType<typeof createECDH>, auth: Buffer): any {
  const salt = raw.subarray(0, 16); const idlen = raw[20]; const sender = raw.subarray(21, 21 + idlen); const box = raw.subarray(21 + idlen);
  const ikm = Buffer.from(hkdfSync('sha256', phone.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), sender]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)); const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const d = createDecipheriv('aes-128-gcm', key, nonce); d.setAuthTag(box.subarray(-16)); const plain = Buffer.concat([d.update(box.subarray(0, -16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString());
}
/** What a push service checks before it accepts: signed by this app, for this service, not expired. */
function signedBy(header: string, vapid: string, aud: string): boolean {
  const [, t, k] = /^vapid t=([^,]+), ?k=(.+)$/.exec(header) ?? []; if (k !== vapid) return false;
  const [h, p, s] = t.split('.'); const raw = Buffer.from(k, 'base64url'); const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  const pub = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  return verify('sha256', Buffer.from(`${h}.${p}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')) && claims.aud === aud && claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 86_400;
}
/** The app's own service worker, on a lock screen that is only a list. */
function lockScreen() {
  const shown: { title: string; body: string; tag: string; sticky: boolean; url: string; close(): void }[] = []; const on: Record<string, (e: any) => void> = {}; let badge = 0;
  const self: any = { addEventListener: (k: string, f: any) => { on[k] = f; }, navigator: { setAppBadge: async (n: number) => { badge = n; }, clearAppBadge: async () => { badge = 0; } }, registration: { getNotifications: async () => [...shown], showNotification: async (title: string, o: any) => { const n = { title, body: o.body, tag: o.tag, sticky: o.requireInteraction, url: o.data.url, close() { shown.splice(shown.indexOf(n), 1); } }; shown.push(n); } } };
  vm.runInNewContext(fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, location: { origin: 'https://mac.example.ts.net:8447' }, caches: {}, fetch: () => {} });
  return { shown, badge: () => badge, async push(d: any) { let p: any; on.push({ data: { json: () => d }, waitUntil: (x: any) => { p = x; } }); await p; } };
}

const { program } = await import('../server/system.ts'); const openssl = program('openssl', ['C:\\Program Files\\Git\\usr\\bin']);
test('an approval reaches the phone signed and sealed, comes back until answered, then stops', { skip: openssl ? false : 'needs openssl' }, async (t) => {
  const pem = path.join(root, 'k.pem'); const crt = path.join(root, 'c.pem');
  execFileSync(openssl!, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', pem, '-out', crt, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
  const cas = tls.getCACertificates('default'); tls.setDefaultCACertificates([...cas, fs.readFileSync(crt, 'utf8')]); t.after(() => tls.setDefaultCACertificates(cas));
  const phone = createECDH('prime256v1'); phone.generateKeys(); const auth = randomBytes(16); const screen = lockScreen();
  const got: { headers: any; data: any; ok: boolean }[] = []; let vapid = ''; let aud = ''; let refuse = 0;
  const srv = https.createServer({ key: fs.readFileSync(pem), cert: fs.readFileSync(crt) }, (req, res) => {
    const b: Buffer[] = []; req.on('data', (x) => b.push(x)).on('end', async () => {
      if (refuse) { res.writeHead(refuse).end('{"reason":"Unregistered"}'); return; }
      const ok = signedBy(String(req.headers.authorization), vapid, aud); const data = decrypt(Buffer.concat(b), phone, auth); got.push({ headers: req.headers, data, ok });
      await screen.push(data); res.writeHead(ok ? 201 : 403).end();
    });
  });
  await new Promise<void>((ok) => srv.listen(0, 'localhost', ok)); t.after(() => { srv.close(); srv.closeAllConnections(); }); aud = `https://localhost:${(srv.address() as AddressInfo).port}`;

  let time = Date.now(); const db = openStore(':memory:'); const bus = createBus(); let settings = { ...DEFAULTS, quietFrom: null, quietTo: null, previews: true } as typeof DEFAULTS;
  const push = createPush(db, bus, { get: () => settings, set: (p) => (settings = { ...settings, ...p }) }, { now: () => time, later: () => {} }); vapid = push.vapidKey();
  const cards = createCards(db, bus, { opened: (c) => push.opened(c), settled: (c) => push.settled(c) }); push.bindCards(cards);
  db.exec("INSERT INTO devices(id,name,token_hash,created_at,last_seen_at) VALUES('d','iPhone','h',0,0)");
  db.prepare("INSERT INTO push_subs(id,device_id,endpoint,p256dh,auth,created_at) VALUES('s','d',?,?,?,0)").run(`${aud}/phone`, phone.getPublicKey('base64url'), auth.toString('base64url'));

  const card = { id: 'ap:1', source: 'approval', topicId: 't:12', title: 'Send the invoice?', body: 'RM1,200 to Ali 🙏', media: [], actions: [{ id: 'ok', label: 'Allow', style: 'primary', kind: 'press' }], state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: time, updatedAt: time } as Card;
  cards.upsert(card);
  const at: number[] = []; const begin = time;
  for (let i = 0; i <= 190; i++) { if (await push.tick()) at.push(i); time = begin + (i + 1) * MIN; }
  assert.deepEqual(at, [0, 1, 3, 10, 30, 60, 120, 180], 'it comes back, then settles to hourly');
  assert.ok(got.every((g) => g.ok), 'every request carried a valid signature'); assert.equal(got[0].headers['content-encoding'], 'aes128gcm'); assert.equal(got[0].headers.urgency, 'high'); assert.ok(Number(got[0].headers.ttl) > 0);
  assert.equal(got[0].headers.topic, createHash('sha256').update('card:ap:1').digest('base64url').slice(0, 32));
  assert.match(got[0].data.body, /Send the invoice\?.*RM1,200 to Ali 🙏/); assert.match(got[1].data.body, /^Still waiting: /); assert.equal(got[0].data.notification.navigate, 'https://mac.example.ts.net:8447/t/t%3A12?card=ap%3A1');
  assert.equal(screen.shown.length, 1, 'repeats replace each other instead of piling up'); assert.equal(screen.shown[0].sticky, true); assert.equal(screen.badge(), 1);

  const n = got.length; cards.settle('ap:1', 'done', 'Allowed');
  for (let i = 0; i < 300; i++) { time += MIN; await push.tick(); }
  assert.equal(got.length, n, 'answered means silent');

  refuse = 410; assert.equal(await push.notify({ title: 'a', body: 'b', url: '/', tag: 'x', urgent: true }), 0);
  assert.ok((db.prepare('SELECT dead_at FROM push_subs').get() as any).dead_at, 'a phone that left is not called again');
});
