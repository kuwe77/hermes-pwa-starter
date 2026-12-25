import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { HERMES_HOME } from '../config.ts';
import type { Card } from '../../shared/types.ts';
import type { Ctx, Env } from '../ctx.ts';
import { crons } from './crons.ts';
import { pa } from './pa.ts';
import { createKit, createMerge, DAY, HISTORY, type Kit, type Source } from './hub.ts';
import { preview } from '../hermes/clean.ts';

export interface SourceStatus { id: string; name: string; ok: boolean; note: string; lastAt: number | null; open: number }
const POLL_MS = 60_000;
const SETTLE_MS = 700;

export function createSources(ctx: Ctx, kit: Kit) {
  const db = ctx.db;
  // First start: what already exists is history. It is listed, but only cards made after this moment may alert (push.ts reads the same mark).
  db.prepare("INSERT OR IGNORE INTO kv(key,value) VALUES('sources.since',?)").run(String(kit.now()));
  const mark = Number((db.prepare("SELECT value FROM kv WHERE key='sources.since'").get() as { value: string }).value);
  const merge = createMerge(ctx);
  /** Add your own here: a file beside crons.ts that turns something on this computer into cards, with buttons if it has a `press`. */
  const all: Source[] = [crons(kit), pa(kit)];
  const state = new Map(all.map((s) => [s.id, { ok: true, note: 'Not read yet', last: null as number | null, busy: false, again: false }]));
  const watchers: fs.FSWatcher[] = [];
  const timers = new Map<string, NodeJS.Timeout>();

  async function sync(src: Source) {
    const st = state.get(src.id)!;
    if (st.busy) { st.again = true; return; }
    st.busy = true;
    try {
      const drafts = src.scan(kit.now() - HISTORY);
      let bad = 0; const news: Card[] = [];
      for (const [i, d] of drafts.entries()) {
        try { if (merge.put(d) && d.news && d.card.createdAt > Math.max(mark, kit.now() - DAY)) news.push(d.card); } catch (e) { bad++; console.error('[sources]', src.id, (e as Error).message); }
        st.last = Math.max(st.last ?? 0, d.card.createdAt);
        if (i % 10 === 9) await new Promise((r) => setImmediate(r));
      }
      merge.sweep(src, new Set(drafts.map((d) => d.card.id)));
      announce(news);
      st.ok = !bad; st.note = bad ? `${bad} could not be read` : 'Up to date';
    } catch (e) {
      // Usually a file caught mid-write. The cards keep their last known state and it is read again shortly.
      const missing = (e as NodeJS.ErrnoException).code === 'ENOENT' || (e as Error).message === 'store missing';
      st.ok = false; st.note = missing ? 'Its file is missing on the computer' : 'Its file could not be read. Trying again.';
      if (!missing) soon(src, 5_000);
    } finally {
      st.busy = false;
      if (st.again) { st.again = false; soon(src); }
    }
  }
  /** A report has nothing to answer, so it alerts once. A job that failed has its own alert in crons.ts. */
  function announce(cards: Card[]) {
    const news = cards.filter((c) => !(c.topicId && ctx.topics.get(c.topicId)?.muted));
    if (!news.length || ctx.settings.get().notifyReports === false) return;
    const one = news.length === 1 ? news[0] : null; const same = news.every((c) => c.topicId === news[0].topicId);
    const url = `${news[0].topicId && same ? `/t/${encodeURIComponent(news[0].topicId)}` : '/'}${one ? `?card=${encodeURIComponent(one.id)}` : ''}`;
    void ctx.push.notify({ title: one ? one.title : `${news.length} new reports`, body: one ? preview(one.body, 260) : news.map((c) => c.title).slice(0, 4).join(', '), privateBody: one ? 'A new report is ready' : `${news.length} new reports are ready`, url, tag: one ? `report:${one.id}` : 'reports' }).catch((e) => console.error('[sources] alert', (e as Error).message));
  }
  function soon(src: Source, wait = SETTLE_MS) {
    if (timers.has(src.id)) return;
    timers.set(src.id, setTimeout(() => { timers.delete(src.id); void sync(src); }, wait).unref());
  }
  function watch() {
    for (const src of all) for (const w of src.watch) {
      try {
        const fw = fs.watch(path.join(kit.home, w.dir), { persistent: false, recursive: !!w.recursive }, (_e, f) => { if (!f || !w.match || w.match.test(path.basename(String(f)))) soon(src); });
        fw.on('error', () => fw.close());
        watchers.push(fw);
      } catch { /* the folder does not exist yet; the slow poll covers it */ }
    }
  }

  /** Two sources can feed one kind of card; the id prefix says whose it is. */
  const owner = (kind: Card['source'], id: string) => all.find((s) => s.kind === kind && id.startsWith(s.prefix)) ?? all.find((s) => s.kind === kind)!;
  for (const kind of new Set(all.filter((s) => s.press).map((s) => s.kind))) ctx.cards.onPress(kind, async ({ card, actionId, input }) => {
    const src = owner(kind, card.id);
    try { return await src.press!({ card, key: card.id.slice(src.prefix.length), actionId, input }); }
    // The card store settles first; this second look brings in new text and buttons.
    finally { soon(src, 300); }
  });

  const waiting = db.prepare("SELECT id FROM cards WHERE source=? AND needs_you=1 AND state IN ('open','late','failed')");
  return {
    sync: async () => { for (const s of all) await sync(s); },
    start() {
      setImmediate(async () => { for (const s of all) await sync(s); watch(); });
      setInterval(() => { for (const s of all) soon(s); }, POLL_MS).unref();
    },
    stop() { for (const w of watchers) w.close(); for (const t of timers.values()) clearTimeout(t); },
    status(): SourceStatus[] {
      return all.map((s) => { const st = state.get(s.id)!; return { id: s.id, name: s.name, ok: st.ok, note: st.note, lastAt: st.last, open: (waiting.all(s.kind) as { id: string }[]).filter((c) => owner(s.kind, c.id) === s).length }; });
    },
  };
}

export function register(app: Hono<Env>, ctx: Ctx) {
  const sources = createSources(ctx, createKit(ctx, HERMES_HOME));
  app.get('/api/sources/status', (c) => c.json(sources.status()));
  // Lets other modules' tests build the app without reading the live Hermes folder.
  if (process.env.HERMES_PWA_SOURCES !== '0') sources.start();
}
