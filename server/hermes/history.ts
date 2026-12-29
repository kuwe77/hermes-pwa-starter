import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openHermesDb } from '../db.ts';
import { GROUP_CHAT, HERMES_HOME, OWNER_ID } from '../config.ts';
import { cleanAssistant, cleanUser, preview, type Clean } from './clean.ts';

export interface Route { sessionKey: string; threadId: string | null; sessionId: string }
export interface Row { id: number; order: number; sessionId: string; role: 'user' | 'assistant'; at: number; kind: string | null; platformId: string | null; clean: Clean }

let db: DatabaseSync | null = null;
export function stateDb(): DatabaseSync {
  db ??= openHermesDb('state.db');
  if (!db) throw new Error('Hermes history is not available');
  return db;
}
const bots = new Map<string, { db: DatabaseSync; ino: number }>();
/** The history of another bot, which Hermes keeps in that bot's own folder. Null while it has none. */
export function botDb(bot: string): DatabaseSync | null {
  const file = path.join(HERMES_HOME, 'profiles', bot, 'state.db'); const st = fs.statSync(file, { throwIfNoEntry: false }); const had = bots.get(bot);
  if (had && had.ino === st?.ino) return had.db;
  if (had) { bots.delete(bot); try { had.db.close(); } catch {} }
  if (!st) return null;
  // Never the frozen way of opening that openHermesDb falls back on: this one is kept, and it has to see new messages.
  try { const d = new DatabaseSync(file, { readOnly: true }); d.prepare('SELECT 1 FROM sessions LIMIT 1').get(); bots.set(bot, { db: d, ino: st.ino }); return d; } catch { return null; }
}
/** Every part of a chat that is not Telegram's, newest first. Hermes goes on in a new part when a chat gets long or starts over, and files each under the one it began with. */
export function parts(owner: string, d = stateDb()): string[] {
  try { const l = (d.prepare('SELECT id FROM sessions WHERE chat_id=? ORDER BY started_at DESC, rowid DESC').all(owner) as { id: string }[]).map((x) => x.id); return l.includes(owner) ? l : [...l, owner]; } catch { return [owner]; }
}
/** The one chat Hermes keeps with each of its bots. Hermes' own app finds it by this name too, so both show the same chat. */
export const BOT_CHAT = 'Bot Chat';
export function botChat(bot: string): { owner: string; current: string } | null {
  const d = botDb(bot); if (!d) return null;
  const s = d.prepare('SELECT id, chat_id c FROM sessions WHERE title=? LIMIT 1').get(BOT_CHAT) as { id: string; c: string | null } | undefined;
  if (!s) return null; const owner = s.c || s.id; return { owner, current: parts(owner, d)[0] };
}
const GROUP_KEY = `agent:main:telegram:group:${GROUP_CHAT}:`;
export const DM_KEY = `agent:main:telegram:dm:${OWNER_ID}`;

/** Only the session id leaves this query; entry_json also embeds prompt context. */
export function routes(): Route[] {
  const rows = stateDb().prepare("SELECT session_key k, json_extract(entry_json,'$.session_id') s FROM gateway_routing WHERE session_key = ? OR session_key LIKE ? ORDER BY updated_at").all(DM_KEY, GROUP_KEY + '%') as { k: string; s: string }[];
  // Hermes can keep the same topic under two scopes. Only the one it wrote last is current: the other still names the chat before /new.
  return [...new Map(rows.filter((r) => r.s).map((r) => [r.k, r])).values()].map((r) => ({ sessionKey: r.k, threadId: r.k === DM_KEY ? null : r.k.slice(GROUP_KEY.length), sessionId: r.s }));
}
/** The topic a session was held in, or null: Hermes only started writing that down in late October. */
export const topicOfKey = (k: string | null) => (k === DM_KEY ? 'dm' : k?.startsWith(GROUP_KEY) ? `t:${k.slice(GROUP_KEY.length)}` : null);

const PAGE = `SELECT m.id,m.session_id,m.role,m.content,m.timestamp,m.platform_message_id,m.display_kind,m.display_order
 FROM messages m WHERE m.session_id=? AND (m.active=1 OR m.compacted=1) AND m.role IN('user','assistant') AND m._compressed_summary=0
 AND COALESCE(m.display_kind,'') NOT IN ('hidden','internal_notification') AND COALESCE(m.content,'')<>'' AND (m.timestamp<? OR (m.timestamp=? AND m.display_order<?))
 AND m.id=(SELECT x.id FROM messages x WHERE x.session_id=m.session_id AND x.display_order=m.display_order AND (x.active=1 OR x.compacted=1) ORDER BY x.active DESC,x.id DESC LIMIT 1)
 ORDER BY m.timestamp DESC, m.display_order DESC LIMIT ?`;

function toRow(r: any): Row {
  return { id: r.id, order: r.display_order ?? r.id, sessionId: r.session_id, role: r.role, at: Math.round(r.timestamp * 1000), kind: r.display_kind, platformId: r.platform_message_id, clean: r.role === 'user' ? cleanUser(r.content) : cleanAssistant(r.content) };
}

/** Sessions of one lane, newest first. `/new` starts another row under the same key. */
export function laneSessions(sessionKey: string, current: string | null): string[] {
  const ids = (stateDb().prepare('SELECT id FROM sessions WHERE session_key=? ORDER BY started_at DESC').all(sessionKey) as { id: string }[]).map((r) => r.id);
  return current ? [current, ...ids.filter((i) => i !== current)] : ids;
}

/** Newest first. Hermes stamps a "tell now" message a moment after the reply that already used it, so close calls follow its own order. */
export function inOrder(rows: Row[]): Row[] {
  const a = [...rows].sort((x, y) => x.at - y.at || x.order - y.order);
  for (let i = 1; i < a.length; i++) for (let k = i; k > 0 && a[k].sessionId === a[k - 1].sessionId && a[k].order < a[k - 1].order && a[k].at - a[k - 1].at < 5000; k--) [a[k], a[k - 1]] = [a[k - 1], a[k]];
  for (let i = 1; i < a.length; i++) if (a[i].at < a[i - 1].at) a[i] = { ...a[i], at: a[i - 1].at };
  return a.reverse();
}

/** Rows can share one timestamp, so a page always ends on a whole group: the next page starts strictly before it. */
export function page(sessionIds: string[], before: number, limit: number, d = stateDb()): Row[] {
  const out: Row[] = [];
  const q = d.prepare(PAGE);
  for (const sid of sessionIds) {
    let at = before / 1000, order = -1, full = false;
    const size = Math.max(limit, 20);
    while (!full) {
      const rows = q.all(sid, at, at, order, size) as any[];
      for (const r of rows) {
        const c = toRow(r);
        if (out.length >= limit && c.at !== out[out.length - 1].at) { full = true; break; }
        if (!c.clean.hidden) out.push(c);
      }
      if (rows.length < size) break;
      ({ timestamp: at, display_order: order } = rows[rows.length - 1]);
    }
    if (out.length >= limit) break;
  }
  return inOrder(out);
}

/** What the owner wrote in these sessions between two moments, oldest first. */
export function typedSince(sessionIds: string[], from: number, to: number, limit = 300, d = stateDb()): Row[] {
  const rows = d.prepare(`SELECT m.id,m.session_id,m.role,m.content,m.timestamp,m.platform_message_id,m.display_kind,m.display_order FROM messages m WHERE m.session_id IN (SELECT value FROM json_each(?)) AND m.timestamp>? AND m.timestamp<=?
    AND (m.active=1 OR m.compacted=1) AND m.role='user' AND m._compressed_summary=0 AND COALESCE(m.display_kind,'') NOT IN ('hidden','internal_notification') AND COALESCE(m.content,'')<>'' ORDER BY m.timestamp, m.id LIMIT ?`).all(JSON.stringify(sessionIds), from / 1000, to / 1000, limit) as any[];
  return rows.map(toRow).filter((r) => !r.clean.hidden);
}

/** What stood in the chat when message `id` was written at `at`: the last words said since `since`, and any that came only after it was written, while it waited its turn. */
export function saidAround(sessionIds: string[], id: number, at: number, since: number, d = stateDb()): { before: string; unseen: string } {
  const rows = (d.prepare("SELECT content, timestamp*1000 at FROM messages WHERE session_id IN (SELECT value FROM json_each(?)) AND id<? AND role='assistant' AND (active=1 OR compacted=1) AND COALESCE(display_kind,'')='' AND trim(COALESCE(content,''))<>'' AND content NOT LIKE 'Operation interrupted%' ORDER BY id DESC LIMIT 12").all(JSON.stringify(sessionIds), id) as { content: string; at: number }[]);
  const words = (r?: { content: string }) => (r ? cleanAssistant(r.content).text : ''); const [top] = rows; if (!top) return { before: '', unseen: '' };
  // Hermes gives a whole stretch one and the same time when it shortens a chat. Then only the order still counts.
  const redated = rows.some((r) => r !== top && Math.abs(r.at - top.at) < 1000); const waited = top.at > at + 5000 && !redated;
  const seen = waited ? rows.find((r) => r.at <= at) : top;
  return { before: seen && seen.at > since ? words(seen) : '', unseen: waited ? words(top) : '' };
}

export interface SessionInfo { id: string; source: string; key: string | null; title: string | null; startedAt: number; lastAt: number; count: number }
/** What the owner would call the length of a chat: messages both of them can read, not tool traffic. */
export function sessionInfo(id: string, d = stateDb()): SessionInfo | null {
  const s = d.prepare('SELECT source,session_key,title,started_at FROM sessions WHERE id=?').get(id) as any;
  if (!s) return null;
  const m = d.prepare("SELECT count(*) n, max(timestamp) t FROM messages WHERE session_id=? AND (active=1 OR compacted=1) AND _compressed_summary=0 AND role IN('user','assistant') AND COALESCE(content,'')<>'' AND COALESCE(display_kind,'') NOT IN ('hidden','internal_notification')").get(id) as { n: number; t: number | null };
  return { id, source: s.source, key: s.session_key, title: s.title || null, startedAt: Math.round(s.started_at * 1000), lastAt: Math.round((m.t ?? s.started_at) * 1000), count: m.n };
}

/** How far Hermes' own list has come. Null when it keeps none, or the list is from before their last message. */
export function planFrom(result: unknown): { done: number; total: number } | null {
  let r: any; try { r = typeof result === 'string' ? JSON.parse(result) : result; } catch { return null; }
  const s = r?.summary; const total = Number(s?.total) - (Number(s?.cancelled) || 0); const done = Number(s?.completed);
  return total > 0 && done >= 0 ? { done: Math.min(done, total), total } : null;
}
export function planNow(sessionId: string, d = stateDb()): { done: number; total: number } | null {
  const r = d.prepare("SELECT content FROM messages WHERE session_id=?1 AND role='tool' AND tool_name IN('todo_list','todo') AND timestamp>=COALESCE((SELECT max(timestamp) FROM messages WHERE session_id=?1 AND role='user' AND COALESCE(display_kind,'')=''),0) ORDER BY id DESC LIMIT 1").get(sessionId) as { content: string } | undefined;
  return r ? planFrom(r.content) : null;
}

export function lastRow(sessionId: string, d = stateDb()): Row | null { return page([sessionId], Number.MAX_SAFE_INTEGER, 1, d)[0] ?? null; }

export function countSince(sessionId: string, at: number, d = stateDb()): number {
  return (d.prepare("SELECT count(*) n FROM messages WHERE session_id=? AND active=1 AND role='assistant' AND COALESCE(content,'')<>'' AND COALESCE(display_kind,'')='' AND timestamp>?").get(sessionId, at / 1000) as { n: number }).n;
}

/** Words, not FTS syntax: each term is quoted so punctuation cannot break the query. `also` names sessions outside Telegram to look in. In another bot's history (`other`) only those count: the rest of it is not a chat of this app. */
export function search(query: string, also: string[] = [], limit = 40, other?: DatabaseSync): (Row & { sessionKey: string | null; snippet: string })[] {
  const terms = query.match(/[\p{L}\p{N}]+/gu);
  if (!terms?.length) return [];
  const match = terms.map((t, i) => (i === terms.length - 1 ? `"${t}"*` : `"${t}"`)).join(' ');
  const rows = (other ?? stateDb()).prepare(`SELECT m.id,m.session_id,m.role,m.content,m.timestamp,m.platform_message_id,m.display_kind,s.session_key FROM messages_fts f JOIN messages m ON m.id=f.rowid JOIN sessions s ON s.id=m.session_id
    WHERE messages_fts MATCH ? AND m.role IN('user','assistant') AND (m.active=1 OR m.compacted=1) AND m._compressed_summary=0 AND COALESCE(m.display_kind,'') NOT IN ('hidden','internal_notification') AND (${other ? '' : "s.source='telegram' OR "}s.id IN (SELECT value FROM json_each(?))) ORDER BY m.id DESC LIMIT ?`).all(match, JSON.stringify(also), limit * 15) as any[];
  // A summarised chat carries its last messages into the next session, so the same words can be stored twice.
  const seen = new Set<string>();
  return rows.map((r) => ({ ...toRow(r), sessionKey: r.session_key as string | null })).filter((r) => { const k = `${r.at}|${r.role}|${r.clean.text.slice(0, 80)}`; return !r.clean.hidden && !seen.has(k) && !!seen.add(k); }).slice(0, limit).map((r) => ({ ...r, snippet: around(r.clean.text, terms) }));
}
/** The words around the first match, so a hit deep in a long reply shows why it was found. */
function around(text: string, terms: string[]): string {
  const all = preview(text, Number.MAX_SAFE_INTEGER); const low = all.toLowerCase();
  const i = Math.min(...terms.map((t) => low.indexOf(t.toLowerCase())).filter((n) => n >= 0));
  return Number.isFinite(i) && i > 90 ? `…${preview(all.slice(all.indexOf(' ', i - 60) + 1), 220)}` : preview(all, 220);
}
