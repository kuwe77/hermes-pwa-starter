import { body } from './body.ts';
import type { Hono } from 'hono';
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import type { Card, Device } from '../shared/types.ts';
import type { Bus, CardsApi, Ctx, Env, PressHandler, PressInput } from './ctx.ts';

const OPEN = new Set<Card['state']>(['open', 'late', 'failed']);
export const isOpen = (c: Card, now = Date.now()) => c.needsYou && OPEN.has(c.state) && !(c.snoozedUntil && c.snoozedUntil > now);

/** Cards, their single-claim presses and the badge count. Adapters feed it; nothing else writes card state. */
export function createCards(db: DatabaseSync, bus: Bus, hooks: { opened(card: Card): void; settled(card: Card): void }): CardsApi & { press(cardId: string, actionId: string, input: PressInput, device: Device): Promise<Card>; snooze(id: string, until: number | null): Card } {
  const handlers = new Map<string, PressHandler>();
  const q = {
    get: db.prepare('SELECT json, private FROM cards WHERE id=?'),
    put: db.prepare('INSERT INTO cards(id,source,topic_id,json,state,needs_you,created_at,updated_at,snoozed_until,private) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET topic_id=excluded.topic_id,json=excluded.json,state=excluded.state,needs_you=excluded.needs_you,updated_at=excluded.updated_at,snoozed_until=excluded.snoozed_until,private=excluded.private'),
    open: db.prepare("SELECT json FROM cards WHERE needs_you=1 AND state IN ('open','late','failed') ORDER BY created_at DESC LIMIT 500"),
    topic: db.prepare('SELECT json FROM cards WHERE topic_id=? AND created_at<? ORDER BY created_at DESC LIMIT ?'),
    claim: db.prepare("INSERT INTO presses(id,card_id,action_id,input,state,device_id,created_at) VALUES(?,?,?,?,'pending',?,?)"),
    finish: db.prepare('UPDATE presses SET state=?,result=?,finished_at=? WHERE id=?'),
    busy: db.prepare("SELECT 1 FROM presses WHERE card_id=? AND state='pending'"),
  };
  // A press interrupted by a restart may or may not have run. It must not be offered again as if it had not.
  for (const r of db.prepare("SELECT id, card_id FROM presses WHERE state='pending'").all() as { id: string; card_id: string }[]) {
    q.finish.run('unknown', 'The app restarted before Hermes confirmed this.', Date.now(), r.id);
    const row = q.get.get(r.card_id) as { json: string; private: string } | undefined;
    if (row) save({ ...JSON.parse(row.json), state: 'unknown', result: 'Not confirmed. Check before trying again.', updatedAt: Date.now() }, JSON.parse(row.private));
  }
  function save(c: Card, priv: Record<string, unknown>) {
    q.put.run(c.id, c.source, c.topicId, JSON.stringify(c), c.state, c.needsYou ? 1 : 0, c.createdAt, c.updatedAt, c.snoozedUntil, JSON.stringify(priv));
  }
  const load = (id: string) => { const r = q.get.get(id) as { json: string; private: string } | undefined; return r ? { card: JSON.parse(r.json) as Card, priv: JSON.parse(r.private) as Record<string, unknown> } : null; };
  const badge = () => bus.emit({ type: 'badge', open: api.open().length });
  const api = {
    upsert(card: Card, priv?: Record<string, unknown>) {
      const old = load(card.id);
      // The owner's snooze and an in-flight press win over a source file that has not caught up yet.
      const next: Card = old ? { ...card, createdAt: old.card.createdAt, snoozedUntil: old.card.snoozedUntil, state: old.card.state === 'working' && card.state === 'open' ? 'working' : card.state } : card;
      if (old && JSON.stringify({ ...old.card, updatedAt: 0 }) === JSON.stringify({ ...next, updatedAt: 0 })) return;
      save(next, priv ?? old?.priv ?? {});
      bus.emit({ type: 'card', card: next });
      const was = old ? isOpen(old.card) : false;
      const is = isOpen(next);
      if (is && !was) hooks.opened(next);
      if (!is && was) hooks.settled(next);
      if (is !== was) badge();
    },
    get: (id: string) => load(id)?.card ?? null,
    priv: (id: string) => load(id)?.priv ?? {},
    open: () => (q.open.all() as { json: string }[]).map((r) => JSON.parse(r.json) as Card).filter((c) => isOpen(c)),
    forTopic: (topicId: string, before: number, limit: number) => (q.topic.all(topicId, before, limit) as { json: string }[]).map((r) => JSON.parse(r.json) as Card),
    settle(id: string, state: Card['state'], result: string | null) {
      const c = load(id)?.card;
      if (c) api.upsert({ ...c, state, result, updatedAt: Date.now() });
    },
    onPress(source: Card['source'], fn: PressHandler) { handlers.set(source, fn); },
    snooze(id: string, until: number | null) {
      const row = load(id);
      if (!row) throw new HttpError(404, 'That card is gone', 'gone');
      const next = { ...row.card, snoozedUntil: until, updatedAt: Date.now() };
      save(next, row.priv);
      bus.emit({ type: 'card', card: next });
      isOpen(next) ? hooks.opened(next) : hooks.settled(next);
      badge();
      return next;
    },
    async press(cardId: string, actionId: string, input: PressInput, device: Device) {
      const row = load(cardId);
      if (!row) throw new HttpError(404, 'That card is gone', 'gone');
      const { card, priv } = row;
      if (!['open', 'late', 'failed'].includes(card.state)) throw new HttpError(409, card.result || 'This one is already handled', 'settled');
      const known = actionId === 'vote' ? !!card.poll : card.actions.some((a) => a.id === actionId) || card.reply?.actionId === actionId || card.edit?.actionId === actionId || card.variants?.some((v) => v.actionId === actionId);
      if (!known) throw new HttpError(400, 'That button is not on this card', 'bad_action');
      if (q.busy.get(cardId)) throw new HttpError(409, 'Already working on it', 'busy');
      const fn = handlers.get(card.source);
      if (!fn) throw new HttpError(501, 'This card cannot be answered here yet', 'no_handler');
      const id = randomUUID();
      try { q.claim.run(id, cardId, actionId, JSON.stringify(input), device.id, Date.now()); } catch { throw new HttpError(409, 'Already pressed. Hermes has not confirmed it yet.', 'busy'); }
      api.settle(cardId, 'working', null);
      try {
        const r = await fn({ card, priv, actionId, input, device });
        q.finish.run(r.state === 'unknown' ? 'unknown' : 'done', r.result, Date.now(), id);
        api.settle(cardId, r.state, r.result);
      } catch (e) {
        const msg = (e as Error).message || 'It did not go through';
        q.finish.run('failed', msg, Date.now(), id);
        api.settle(cardId, 'failed', msg);
      }
      return api.get(cardId)!;
    },
  };
  return api;
}

export class HttpError extends Error { status: number; code: string; constructor(status: number, message: string, code: string) { super(message); this.status = status; this.code = code; } }

export function registerCards(app: Hono<Env>, ctx: Ctx & { cards: ReturnType<typeof createCards> }) {
  // One that nobody confirmed stays on the list until they say they checked it, but it neither alerts nor counts.
  const unsure = ctx.db.prepare("SELECT json FROM cards WHERE needs_you=1 AND state='unknown' ORDER BY created_at DESC LIMIT 100");
  app.get('/api/cards/open', (c) => c.json([...ctx.cards.open(), ...(unsure.all() as { json: string }[]).map((r) => JSON.parse(r.json) as Card)].sort((a, b) => b.createdAt - a.createdAt)));
  app.get('/api/cards/:id', (c) => { const card = ctx.cards.get(c.req.param('id')); if (!card) throw new HttpError(404, 'That card is gone', 'gone'); return c.json(card); });
  app.post('/api/cards/:id/press', async (c) => {
    const b = await body(c);
    const input: PressInput = { text: typeof b.text === 'string' ? b.text.slice(0, 20_000) : undefined, optionIds: Array.isArray(b.optionIds) ? b.optionIds.map(String).slice(0, 20) : undefined };
    ctx.audit(c.var.device.id, 'press', `${c.req.param('id')} ${b.actionId}`);
    return c.json(await ctx.cards.press(c.req.param('id'), String(b.actionId ?? ''), input, c.var.device));
  });
  app.post('/api/cards/:id/snooze', async (c) => { const b = await body(c); return c.json(ctx.cards.snooze(c.req.param('id'), typeof b.until === 'number' ? b.until : null)); });
  app.post('/api/cards/:id/dismiss', (c) => { ctx.cards.settle(c.req.param('id'), 'closed', 'Dismissed'); return c.json(ctx.cards.get(c.req.param('id'))); });
}
