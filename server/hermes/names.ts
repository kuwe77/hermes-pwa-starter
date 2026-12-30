import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, GROUP_CHAT, HERMES_HOME } from '../config.ts';
import { stateDb, type Route } from './history.ts';

const line = (v: unknown) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; return s.length > 80 ? `${s.slice(0, 77).trimEnd()}...` : s; };
/** Hermes numbers the parts of a long chat: "Trip to Penang #2". */
const title = (v: unknown) => line(v).replace(/ #\d+$/, '');

/** A small file that is read again only when it changed. */
function kept<T>(file: string, read: (json: any) => Map<string, T>) {
  let at = ''; let now = new Map<string, T>();
  return () => { const st = fs.statSync(file, { throwIfNoEntry: false }); const key = st ? `${st.mtimeMs} ${st.size}` : ''; if (key !== at) { try { now = st ? read(JSON.parse(fs.readFileSync(file, 'utf8'))) : new Map(); at = key; } catch { /* half written: the next look has it whole */ } } return now; };
}
/** What Telegram itself calls each topic, as the app's plugin in Hermes saw it on a message (plugin/hermes-pwa/__init__.py). */
const seen = kept(path.join(DATA_DIR, 'topic-names.json'), (j) => new Map(Object.entries(j?.[GROUP_CHAT] ?? {}).map(([k, v]) => [k, line(v)])));
/** Topics named in Hermes' own settings. Hermes writes "Group / Name" for one it had a chat in, and "Group / topic 12" when it knows no name. */
const listed = kept(path.join(HERMES_HOME, 'channel_directory.json'), (j) => new Map<string, string>(((j?.platforms ?? j)?.telegram ?? []).filter((c: any) => String(c?.id ?? '').startsWith(`${GROUP_CHAT}:`)).map((c: any) => [String(c.id).slice(GROUP_CHAT.length + 1), line(c.name)])));
function named(): Map<string, string> {
  const all = listed(); if (!all.size) return all; let group = '';
  try { group = line((stateDb().prepare("SELECT json_extract(entry_json,'$.origin.chat_name') n FROM gateway_routing WHERE session_key LIKE ? ORDER BY updated_at DESC LIMIT 1").get(`agent:main:telegram:group:${GROUP_CHAT}:%`) as { n: string } | undefined)?.n); } catch { /* an older Hermes */ }
  const own = (n: string) => { for (const g of [group, GROUP_CHAT]) if (g && n.startsWith(`${g} / `)) return n.slice(g.length + 3); return n; };
  return new Map([...all].map(([k, n]) => [k, own(n)] as const).filter(([, n]) => n && !/(^| \/ )topic \d+$/.test(n)));
}
/** The title of the chat now going on in a topic, or of the last one before it that had a title: a chat gets its title only after the first answer. */
function titles(routes: Route[]): Map<string, string> {
  const out = new Map<string, string>(); let q; try { q = stateDb().prepare("SELECT title FROM sessions WHERE (id=?1 OR session_key=?2) AND COALESCE(title,'')<>'' ORDER BY id=?1 DESC, started_at DESC LIMIT 1"); } catch { return out; }
  for (const r of routes) if (r.threadId) { const t = title((q.get(r.sessionId, r.sessionKey) as { title: string } | undefined)?.title); if (t) out.set(r.threadId, t); }
  return out;
}

/** A name for every Telegram topic somebody or something has named. Your own names, in the app or in config.json, go before these. */
export function topicNames(routes: Route[]): Map<string, string> {
  // The first topic of every Telegram group is General, and no message says so.
  const all = new Map([...titles(routes), ['1', 'General'] as const, ...seen(), ...named()]); for (const [k, v] of all) if (!v) all.delete(k); return all;
}
