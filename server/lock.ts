import type { Context, Hono } from 'hono';
import type { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { LOCK_AFTER, type Lock, type LockAnswer } from '../shared/lock.ts';
import type { Ctx, Env } from './ctx.ts';
import { body } from './body.ts';
import { HttpError } from './cards.ts';

const MIN = 60_000;
/** Five wrong ones are free. After that every wrong one makes them wait, longer each time. */
const FREE = 5; const WAITS = [1, 5, 15];
interface Row { device_id: string; hash: string; after_min: number | null; shut: number }
interface Tries { n: number; until: number }

const seal = (pin: string, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const fits = (pin: string, hash: string) => { const [salt, key] = hash.split(':'); return timingSafeEqual(Buffer.from(key, 'hex'), scryptSync(pin, salt, 32)); };

/** The PIN of each device. It is kept and checked here and never on the device, and while a device is locked everything else is shut for it. */
export function createLock(db: DatabaseSync, audit: Ctx['audit'], now: () => number, /** Ends what a device is still being sent. */ cut: (deviceId: string) => void) {
  const q = {
    get: db.prepare('SELECT * FROM locks WHERE device_id=?'),
    put: db.prepare('INSERT INTO locks(device_id,hash,after_min,shut,set_at) VALUES(?,?,?,0,?) ON CONFLICT(device_id) DO UPDATE SET hash=excluded.hash, set_at=excluded.set_at'),
    after: db.prepare('UPDATE locks SET after_min=? WHERE device_id=?'),
    shut: db.prepare('UPDATE locks SET shut=? WHERE device_id=?'),
    drop: db.prepare('DELETE FROM locks WHERE device_id=?'),
    last: db.prepare('SELECT l.* FROM locks l JOIN devices d ON d.id=l.device_id WHERE d.revoked_at IS NULL ORDER BY l.set_at DESC LIMIT 1'),
    same: db.prepare('INSERT INTO locks(device_id,hash,after_min,shut,set_at) VALUES(?,?,?,1,?)'),
    tries: db.prepare("SELECT value FROM kv WHERE key='pin_tries'"),
    keep: db.prepare("INSERT INTO kv(key,value) VALUES('pin_tries',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"),
  };
  const row = (id: string) => q.get.get(id) as Row | undefined;
  const view = (id: string): Lock | null => { const r = row(id); return r ? { after: r.after_min } : null; };
  // Counted for all devices together and kept over a restart, so neither starts the count again.
  const tries = (): Tries => JSON.parse((q.tries.get() as { value: string } | undefined)?.value ?? '{"n":0,"until":0}');
  const clean = () => { q.keep.run('{"n":0,"until":0}'); };

  /** Null when it is the right one. */
  function wrong(id: string, pin: unknown): LockAnswer | null {
    const r = row(id); if (!r) return null;
    const t = tries(); const left = t.until - now(); if (left > 0) return { ok: false, wait: Math.ceil(left / 1000) };
    if (typeof pin === 'string' && /^\d{4}$/.test(pin) && fits(pin, r.hash)) { clean(); return null; }
    const n = t.n + 1; const wait = n < FREE ? 0 : WAITS[Math.min(n - FREE, WAITS.length - 1)] * MIN; q.keep.run(JSON.stringify({ n, until: wait ? now() + wait : 0 })); audit(id, 'pin.wrong');
    return wait ? { ok: false, wait: wait / 1000 } : { ok: false, left: FREE - n };
  }
  const open = new Set(['POST /api/lock/open', 'POST /api/lock/now', 'POST /api/push/arrived']);
  /** Alerts still arrive on a locked device. Nothing else gets through. */
  function check(c: Context, id: string) { if (row(id)?.shut && !open.has(`${c.req.method} ${c.req.path}`)) throw new HttpError(423, 'Hermes is locked on this device', 'locked'); }
  /** They proved who they are in another way, so a PIN they forgot goes. */
  function forgot(id: string) { if (!row(id)?.shut) return; q.drop.run(id); clean(); audit(id, 'pin.forgot'); }

  /** A device that only had to tap once to sign in starts locked, with the PIN that was set last, if there is one on any device. */
  function inherit(id: string) { const r = q.last.get() as (Row & { set_at: number }) | undefined; if (!r) return; q.same.run(id, r.hash, r.after_min, r.set_at); audit(id, 'pin.inherited'); }

  function register(app: Hono<Env>) {
    const said = (id: string): LockAnswer => ({ ok: true, lock: view(id) });
    app.post('/api/lock/set', async (c) => {
      const b = await body(c); const id = c.var.device.id;
      if (typeof b.pin !== 'string' || !/^\d{4}$/.test(b.pin)) throw new HttpError(400, 'A PIN has 4 digits', 'bad_pin');
      const no = wrong(id, b.was); if (no) return c.json(no);
      q.put.run(id, seal(b.pin), null, now()); audit(id, 'pin.set'); return c.json(said(id));
    });
    app.post('/api/lock/after', async (c) => {
      const b = await body(c); const id = c.var.device.id;
      if (b.after !== null && !LOCK_AFTER.includes(b.after)) throw new HttpError(400, 'Choose one of the times', 'bad_time');
      q.after.run(b.after, id); return c.json(said(id));
    });
    app.post('/api/lock/off', async (c) => { const id = c.var.device.id; const no = wrong(id, (await body(c)).pin); if (no) return c.json(no); q.drop.run(id); audit(id, 'pin.off'); return c.json(said(id)); });
    app.post('/api/lock/now', (c) => { const id = c.var.device.id; if (q.shut.run(1, id).changes) cut(id); return c.json(said(id)); });
    app.post('/api/lock/open', async (c) => { const id = c.var.device.id; const no = wrong(id, (await body(c)).pin); if (no) return c.json(no); q.shut.run(0, id); return c.json(said(id)); });
  }
  return { register, check, view, forgot, inherit, drop: (id: string) => { q.drop.run(id); } };
}
