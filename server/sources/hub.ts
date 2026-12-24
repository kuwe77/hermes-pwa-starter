import type { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import type { Card } from '../../shared/types.ts';
import type { Ctx, PressInput } from '../ctx.ts';
import { openHermesDb } from '../db.ts';

export const DAY = 86_400_000;
/** How far back a source is read. An older card is history and is left out. */
export const HISTORY = 7 * DAY;

/** What a source says about one card right now. `media` holds paths on the computer, copied into the app's store once. `news` is worth one alert although it asks nothing. */
export interface Draft { card: Card; media?: string[]; news?: boolean; /** Hermes or they closed it for certain, so an unconfirmed press no longer matters. */ final?: boolean; priv?: Record<string, unknown> }
export interface Outcome { state: Card['state']; result: string | null }
export interface Press { card: Card; key: string; actionId: string; input: PressInput }

export interface Source {
  id: string;
  name: string;
  /** The card source it feeds, and the id prefix that marks its own cards. */
  kind: Card['source'];
  prefix: string;
  watch: { dir: string; match?: RegExp; recursive?: boolean }[];
  /** Everything newer than `since`. Throws when the owning file cannot be read, which leaves the cards as they are. */
  scan(since: number): Draft[];
  /** Set it when a record vanishing from the source means the card is over. */
  missing?(key: string): Outcome;
  press?(p: Press): Promise<Outcome>;
}

/** Tools an adapter gets. `home` is Hermes' folder, or a copy of it in tests. */
export interface Kit {
  ctx: Ctx;
  home: string;
  now(): number;
  json<T = any>(rel: string): T;
  rows(rel: string, sql: string, ...args: (string | number)[]): any[];
}

export function createKit(ctx: Ctx, home: string): Kit {
  const cache = new Map<string, { stamp: string; value: any }>();
  const at = (rel: string) => path.join(home, rel);
  return {
    ctx, home, now: () => Date.now(),
    json(rel) {
      const file = at(rel); const s = fs.statSync(file); const stamp = `${s.mtimeMs}:${s.size}:${s.ino}`;
      const hit = cache.get(file);
      if (hit?.stamp === stamp) return hit.value;
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (cache.size > 3000) cache.clear();
      cache.set(file, { stamp, value });
      return value;
    },
    rows(rel, sql, ...args) {
      const db: DatabaseSync | null = openHermesDb(at(rel));
      if (!db) throw new Error('store missing');
      try { return db.prepare(sql).all(...args) as any[]; } finally { db.close(); }
    },
  };
}

const LIVE = new Set<Card['state']>(['open', 'late', 'failed']);

/** Merges what sources report into the app's cards without undoing what the owner or a press already settled. */
export function createMerge(ctx: Ctx) {
  const pressing = ctx.db.prepare("SELECT 1 FROM presses WHERE card_id=? AND state='pending'");
  const mine = ctx.db.prepare("SELECT id FROM cards WHERE source=? AND state IN ('open','late','failed')");
  return {
    /** True when the card is new here. */
    put(d: Draft): boolean {
      const now = Date.now();
      const old = ctx.cards.get(d.card.id);
      if (!old && d.card.createdAt < now - HISTORY) return false;
      const card: Card = { ...d.card };
      if (old) {
        if (old.state === 'closed' && old.result === 'Dismissed' && LIVE.has(card.state)) return false;
        // Answered here. A source that has not caught up yet still shows it as open.
        if (old.state === 'done' && LIVE.has(card.state)) return false;
        // Our own press said "unknown" or "failed". The source still showing it as open does not make that untrue.
        if (old.state === 'unknown' && (card.state === 'open' || (card.state === 'closed' && !d.final))) return false;
        // The work was dropped and the card is waiting again. The store refuses 'working' to 'open', so it passes through 'late'.
        if (old.state === 'working' && card.state === 'open' && !pressing.get(card.id)) card.state = 'late';
        if (old.state === 'failed' && card.state === 'open') { card.state = 'failed'; card.result = old.result; }
      }
      const paths = d.media ?? [];
      const priv = ctx.cards.priv(card.id);
      const key = paths.join('\n');
      // Fewer pictures than paths means one was refused last time, so it is tried again.
      if (old && priv.mediaKey === key && old.media.length === paths.length) card.media = old.media;
      else card.media = paths.map((p) => ctx.files.capture(p, { topicId: card.topicId, messageId: card.id, origin: 'cron', at: card.createdAt })).filter((x): x is string => !!x).map((id) => ctx.files.media(id)).filter((m) => m !== null);
      ctx.cards.upsert(card, { ...priv, ...d.priv, mediaKey: key });
      return !old;
    },
    sweep(src: Source, seen: Set<string>) {
      if (!src.missing) return;
      for (const { id } of mine.all(src.kind) as { id: string }[]) {
        if (!id.startsWith(src.prefix) || seen.has(id)) continue;
        // A press in flight reports for itself; `mine` leaves 'working' cards alone.
        const o = src.missing(id.slice(src.prefix.length));
        ctx.cards.settle(id, o.state, o.result);
      }
    },
  };
}

/** The fields every card shares, so adapters only state what differs. */
export function blank(p: Pick<Card, 'id' | 'source' | 'topicId' | 'title' | 'body' | 'createdAt' | 'updatedAt'> & Partial<Card>): Card {
  return { media: [], actions: [], state: 'info', result: null, needsYou: false, liveUntil: null, snoozedUntil: null, ...p };
}
