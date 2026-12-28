import type { Hono } from 'hono';
import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { DATA_DIR, DIST, GROUP_CHAT, ASSISTANT, HERMES_HOME, LANGUAGE, OWNER, OWNER_ID, PRIVATE_BOTS } from './config.ts';
import type { Ctx, Env } from './ctx.ts';
import { openHermesDb } from './db.ts';
import { control } from './hermes/control.ts';
import type { Bot, Cron } from '../shared/types.ts';

const PERSONAS: Record<string, { name?: string; role?: string; accent: string }> = {
  default: { name: ASSISTANT, role: 'Main assistant', accent: '#0f766e' },
};
const ACCENTS = ['#2dd4bf', '#fb923c', '#38bdf8', '#fbbf24', '#f472b6', '#4ade80'];
const HIDDEN = '[hidden]';
/** Hermes' own words for how hard to think, weakest first. */
const LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const;
const DAY = 86_400_000;

export const myMidnight = (now: number) => new Date(now).setHours(0, 0, 0, 0);
/** The day a moment falls on here, counted from 1970. Worked out for each moment, because clocks change twice a year in many places. */
export const dayOf = (at: number) => Math.floor((at - new Date(at).getTimezoneOffset() * 60_000) / DAY);
const dayName = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

/** Blanks anything shaped like a credential. Over-hiding an id is fine; showing a key is not. */
export function redact(text: string): string {
  return text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN)
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|glpat|xox[a-z]|whsec|re|hf|npm)[-_][A-Za-z0-9_-]{12,}/g, HIDDEN)
    .replace(/\b(?:AKIA|ASIA|AIza|ya29\.)[A-Za-z0-9_-]{12,}/g, HIDDEN)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?/g, HIDDEN)
    .replace(/\b\d{7,12}:[A-Za-z0-9_-]{30,}/g, HIDDEN)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, `$1 ${HIDDEN}`)
    .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, `$1${HIDDEN}@`)
    .replace(/\b((?:[\w-]*(?:password|passwd|passcode|passphrase|secret|token|api[ _-]?key|access[ _-]?key|private[ _-]?key|cookie)|pin(?: code)?)["'`*]*\s*[:=]\s*)(?!\[hidden\]|["'`]?~?\/)("[^"\n]*"|'[^'\n]*'|`[^`\n]*`|[^\s,;]+)/gi, `$1${HIDDEN}`)
    .replace(/\b((?:password|passcode|passphrase|secret|token|api key|pin)\s+is\s+)(?=\S*\d)[^\s,;]+/gi, `$1${HIDDEN}`)
    .replace(/(?<![\w/.-])(?=[A-Za-z0-9_+-]*\d)(?=[A-Za-z0-9_+-]*[A-Za-z])[A-Za-z0-9_+]{28,}={0,2}(?![\w/])/g, HIDDEN);
}

/** "Dev — Website developer. Looks after…" becomes a name and one short role. */
export function persona(id: string, description: string, soul = ''): { name: string; role: string; accent: string } {
  const p = PERSONAS[id];
  const m = description.match(/^([^\n]{2,30}?)\s+[—–-]\s+([\s\S]+)$/);
  const own = soul.match(/^#\s+(.{2,40})$/m)?.[1] ?? soul.match(/You are \*\*([^*]{2,40})\*\*/)?.[1];
  const role = (m?.[2] ?? description).replace(/\s*\([^)]*\)/g, '').split(/(?<=[.!?])\s|\n/)[0].replace(/\.$/, '').trim();
  return {
    name: p?.name ?? m?.[1] ?? own?.trim() ?? id, role: p?.role ?? (role.length > 90 ? role.slice(0, 89).trimEnd() + '…' : role || 'Bot'),
    accent: p?.accent ?? ACCENTS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % ACCENTS.length],
  };
}

const homeOf = (id: string) => (id === 'default' ? HERMES_HOME : path.join(HERMES_HOME, 'profiles', id));
const readText = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

/** Reads one small file, and only for a bot whose description has no name in it. */
const whoIs = (p: { name: string; description?: string }) => { const d = p.description ?? ''; return persona(p.name, d, PERSONAS[p.name]?.name || PRIVATE_BOTS.has(p.name) || / [—–-] /.test(d) ? '' : readText(path.join(homeOf(p.name), 'SOUL.md')) ?? ''); };

export function memoryText(id: string): string | null {
  if (PRIVATE_BOTS.has(id)) return null;
  const t = readText(path.join(homeOf(id), 'memories/MEMORY.md'));
  return t?.trim() ? redact(t) : null;
}

/** The gateway lists skills without their group, which is the folder they sit in. */
function skillGroups(id: string): Map<string, string> {
  const out = new Map<string, string>(); const root = path.join(homeOf(id), 'skills');
  const dirs = (d: string) => { try { return fs.readdirSync(d).filter((n) => !n.startsWith('.')); } catch { return []; } };
  for (const a of dirs(root)) {
    if (fs.existsSync(path.join(root, a, 'SKILL.md'))) { out.set(a, 'general'); continue; }
    for (const b of dirs(path.join(root, a))) if (fs.existsSync(path.join(root, a, b, 'SKILL.md'))) out.set(b, a);
  }
  return out;
}

/** One plain list under one section of a config.yaml. Null means it is written in a way this does not read, so the caller must not replace it. */
export function yamlList(text: string, section: string, key: string): string[] | null {
  const bare = (v: string) => { const q = v.match(/^(?:"([^"\\]*)"|'([^']*)')\s*(?:#.*)?$/); return q ? q[1] ?? q[2] : v.replace(/\s+#.*$/, '').trim(); };
  const plain = (v: string) => (/^[\w./:@ -]+$/.test(v) ? v : null);
  let inside = false; let depth = -1; let out: string[] | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const pad = line.length - line.trimStart().length; const t = line.trim();
    if (out) { const item = t.match(/^-\s+(.+)$/); if (item && pad >= depth) { const v = plain(bare(item[1])); if (v === null) return null; out.push(v); continue; } if (pad > depth) return null; return out; }
    if (!pad) { const top = t.match(/^["']?([\w-]+)["']?:\s*(.*)$/); inside = top?.[1] === section; if (inside && bare(top![2]) && !top![2].startsWith('#')) return top![2].trim() === '{}' ? [] : null; continue; }
    if (!inside) continue;
    if (depth < 0) depth = pad;
    const m = pad === depth && t.match(/^["']?([\w-]+)["']?:\s*(.*)$/);
    if (!m || m[1] !== key) continue;
    const rest = m[2].replace(/^#.*$/, '').trim();
    if (!rest) { out = []; continue; }
    const row = rest.match(/^\[([^\]]*)\]\s*(?:#.*)?$/);
    if (!row) return null;
    const all = row[1].split(',').map((v) => v.trim()).filter(Boolean).map((v) => plain(bare(v)));
    return all.includes(null) ? null : (all as string[]);
  }
  return out ?? [];
}
const configList = (id: string, section: string, key: string) => { const f = path.join(homeOf(id), 'config.yaml'); const t = readText(f); return t === null ? (fs.existsSync(f) ? null : []) : yamlList(t, section, key); };

// ---- usage ---------------------------------------------------------------
interface Tally { days: Map<number, { tokens: number; turns: number }>; topics: Map<string, { name: string; tokens: number; turns: number }>; models: Map<string, number>; tokens: number; turns: number; lastAt: number | null }
const SPENT = 'COALESCE(input_tokens,0)+COALESCE(cache_write_tokens,0)+COALESCE(output_tokens,0)';
const ACTIVE = 'COALESCE(last_activity_at,started_at)';

/**
 * Hermes keeps one running total per session, and a topic's session lives for months. Each session's
 * total is therefore spread over its days by message count, so the figures are close, not exact.
 * Tokens are fresh input plus output; re-read cache is left out because it would drown everything else.
 */
export function tally(db: DatabaseSync, from: number, topicOf: (s: { id: string; source: string; chat_id: string | null; thread_id: string | null }) => { key: string; name: string } | null): Tally {
  const out: Tally = { days: new Map(), topics: new Map(), models: new Map(), tokens: 0, turns: 0, lastAt: null };
  const pick = `SELECT id FROM sessions WHERE ${ACTIVE}>=? AND ${SPENT}>0`;
  const sessions = db.prepare(`SELECT id,source,chat_id,thread_id,parent_session_id parent,model,${ACTIVE} at,${SPENT} spent FROM sessions WHERE ${ACTIVE}>=? AND ${SPENT}>0`).all(from / 1000) as any[];
  const perDay = new Map<string, Map<number, number>>(); const turns = new Map<string, Map<number, number>>();
  const put = (m: typeof perDay, r: any) => { let d = m.get(r.s); if (!d) m.set(r.s, (d = new Map())); d.set(r.day, r.n); };
  const day = "(strftime('%s',date(m.timestamp,'unixepoch','localtime'))/86400)";
  for (const r of db.prepare(`WITH w AS MATERIALIZED (${pick}) SELECT m.session_id s,${day} day,count(*) n FROM w CROSS JOIN messages m ON m.session_id=w.id GROUP BY 1,2`).all(from / 1000)) put(perDay, r);
  for (const r of db.prepare(`WITH w AS MATERIALIZED (${pick}) SELECT m.session_id s,${day} day,count(DISTINCT COALESCE(m.display_order,m.id)) n FROM w CROSS JOIN messages m ON m.session_id=w.id WHERE m.timestamp>=? AND m.role='user' AND m._compressed_summary=0 AND COALESCE(m.display_kind,'')='' GROUP BY 1,2`).all(from / 1000, from / 1000)) put(turns, r);
  const models = new Map<string, { model: string; n: number }[]>();
  for (const r of db.prepare(`WITH w AS MATERIALIZED (${pick}) SELECT u.session_id s,u.model,sum(u.input_tokens+u.cache_write_tokens+u.output_tokens) n FROM w CROSS JOIN session_model_usage u ON u.session_id=w.id GROUP BY 1,2`).all(from / 1000) as any[]) { const l = models.get(r.s) ?? []; l.push({ model: r.model, n: r.n }); models.set(r.s, l); }

  const up = db.prepare('SELECT id,source,chat_id,thread_id,parent_session_id parent FROM sessions WHERE id=?');
  const place = (s: any) => { for (let i = 0, cur = s; cur && i < 6; i++) { const t = topicOf(cur); if (t) return t; cur = cur.parent ? up.get(cur.parent) : null; } return s.source === 'cron' ? { key: 'cron', name: 'Scheduled jobs' } : { key: 'other', name: 'Other' }; };
  const first = dayOf(from);
  for (const s of sessions) {
    const spread = perDay.get(s.id) ?? new Map([[dayOf(s.at * 1000), 1]]);
    const all = [...spread.values()].reduce((a, b) => a + b, 0);
    let tokens = 0; let n = 0;
    for (const [d, c] of spread) {
      if (d < first) continue;
      const share = (s.spent * c) / all; const t = turns.get(s.id)?.get(d) ?? 0;
      const row = out.days.get(d) ?? { tokens: 0, turns: 0 }; row.tokens += share; row.turns += t; out.days.set(d, row);
      tokens += share; n += t;
    }
    out.tokens += tokens; out.turns += n;
    const t = place(s); const row = out.topics.get(t.key) ?? { name: t.name, tokens: 0, turns: 0 };
    row.tokens += tokens; row.turns += n; out.topics.set(t.key, row);
    const used = models.get(s.id)?.filter((m) => m.n > 0) ?? [{ model: s.model || 'unknown', n: 1 }];
    const sum = used.reduce((a, m) => a + m.n, 0) || 1;
    for (const m of used) out.models.set(m.model, (out.models.get(m.model) ?? 0) + (tokens * m.n) / sum);
  }
  // Script jobs open empty sessions every few minutes; those are not activity.
  const last = db.prepare(`SELECT ${ACTIVE} at FROM sessions WHERE source<>'cron' ORDER BY ${ACTIVE} DESC LIMIT 1`).get() as { at: number } | undefined;
  out.lastAt = last ? Math.round(last.at * 1000) : null;
  return out;
}

export interface Usage { days: { date: string; tokens: number; turns: number }[]; byBot: { id: string; name: string; tokens: number }[]; byTopic: { topicId: string | null; name: string; turns: number; tokens: number }[]; byModel: { model: string; tokens: number }[] }

function createUsage(ctx: Ctx) {
  const cache = new Map<number, { at: number; bots: Map<string, Tally>; from: number }>();
  const topicOf = (s: { id: string; source: string; chat_id: string | null; thread_id: string | null }) => {
    const live = ctx.topics.bySession(s.id);
    if (live) return { key: live.id, name: live.name };
    if (s.source !== 'telegram') return null;
    if (s.chat_id !== GROUP_CHAT && s.chat_id !== OWNER_ID) return { key: 'telegram', name: 'Other Telegram chats' };
    const key = s.chat_id === GROUP_CHAT ? `t:${s.thread_id || '1'}` : 'dm';
    return { key, name: ctx.topics.get(key)?.name ?? (key === 'dm' ? ASSISTANT : `Topic ${s.thread_id || '1'}`) };
  };
  return (days: number, ids: string[]) => {
    const hit = cache.get(days);
    if (hit && Date.now() - hit.at < 5 * 60_000 && ids.every((i) => hit.bots.has(i))) return hit;
    const first = new Date(myMidnight(Date.now())); first.setDate(first.getDate() - (days - 1)); const from = first.getTime(); const bots = new Map<string, Tally>();
    for (const id of ids) {
      const empty: Tally = { days: new Map(), topics: new Map(), models: new Map(), tokens: 0, turns: 0, lastAt: null };
      const db = openHermesDb(id === 'default' ? 'state.db' : `profiles/${id}/state.db`);
      try { bots.set(id, db ? tally(db, from, id === 'default' ? topicOf : () => null) : empty); }
      catch (e) { console.error('[usage]', id, (e as Error).message); bots.set(id, empty); }
      finally { db?.close(); }
    }
    const fresh = { at: Date.now(), bots, from };
    cache.set(days, fresh);
    return fresh;
  };
}

// ---- gateway -------------------------------------------------------------
/** Gateway RPC whose failure reads as a sentence instead of a stack trace. */
export async function ask<T = any>(ctx: Ctx, method: string, params: Record<string, unknown> = {}, timeout?: number): Promise<T> {
  try { return await ctx.gw.rpc<T>(method, params, timeout); }
  catch (e) { console.error('[hermes]', method, redact((e as Error).message).slice(0, 200)); throw new HttpError(503, /took too long/.test((e as Error).message) ? 'Hermes took too long to answer. Try again.' : 'Hermes did not answer that. Try again in a minute.', 'hermes'); }
}

type Ctl = typeof control;
const base = (p: string) => path.basename(p);
/** Names Hermes is serving now. Null when the gateway is not answering. */
async function served(ctl: Ctl): Promise<{ on: Set<string>; id: any } | null> {
  try { const id = await ctl('identify'); return { id, on: new Set((id.served_profiles ?? []).map((p: any) => (typeof p === 'string' ? p : p.profile_id === id.hermes_home ? 'default' : base(p.profile_id ?? p.home ?? '')))) }; } catch { return null; }
}
const parkedFile = (id: string) => path.join(homeOf(id), 'gateway.parked');

/** Hermes answers `pending` after 5 s and keeps working; following it reads the real outcome. */
async function lifecycle(ctl: Ctl, verb: 'serve-profile' | 'unserve-profile', name: string) {
  let r = await ctl(verb, { name });
  for (const end = Date.now() + 30_000; r?.pending && r.follow && !r.error && Date.now() < end;) r = await ctl(verb, { name, follow: true });
  return r;
}

export function register(app: Hono<Env>, ctx: Ctx, ctl: Ctl = control) {
  const usage = createUsage(ctx);
  const described = new Map<string, { at: number; model: string; provider: string; skills: number }>();
  /** The roster only fills model and skills for Hermes; the others have to be asked for one by one. */
  async function basics(p: any) {
    if (p.model) return { model: p.model as string, provider: p.provider as string, skills: (p.skill_count ?? 0) as number };
    const hit = described.get(p.name);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit;
    const d = await ask(ctx, 'profiles.describe', { name: p.name }).catch(() => null);
    const row = { at: Date.now(), model: d?.model?.default ?? '', provider: d?.model?.provider ?? '', skills: d?.skills?.length ?? p.skill_count ?? 0 };
    if (d) described.set(p.name, row);
    return row;
  }
  let models: { at: number; rows: { provider: string; name: string; models: string[] }[] } | null = null;

  async function bots(): Promise<Bot[]> {
    const [list, live] = await Promise.all([ask(ctx, 'profiles.list'), served(ctl)]);
    const rows = list.profiles as any[]; const u = usage(30, rows.map((p) => p.name));
    const facts = await Promise.all(rows.map(basics));
    return rows.map((p, i) => {
      const who = whoIs(p); const t = u.bots.get(p.name)!;
      return {
        id: p.name, name: p.display_name || who.name, role: who.role, model: facts[i].model, provider: facts[i].provider, skills: facts[i].skills, isMain: p.name === 'default', locked: PRIVATE_BOTS.has(p.name),
        state: p.name !== 'default' && fs.existsSync(parkedFile(p.name)) ? 'paused' : live?.on.has(p.name) ? 'on' : 'off',
        lastActiveAt: t.lastAt, tokens30d: Math.round(t.tokens), turns30d: t.turns, accent: who.accent,
        avatar: p.has_avatar ? `/api/bots/${p.name}/avatar` : null,
      } satisfies Bot;
    });
  }
  async function bot(id: string) { const b = (await bots()).find((x) => x.id === id); if (!b) throw new HttpError(404, 'That bot is not in Hermes', 'no_bot'); return b; }
  // Hermes' own list shrinks and grows between calls, so a model it offered earlier today stays on offer. Its default always is.
  const seen = new Map<string, Map<string, number>>();
  /** What Hermes says about thinking, per `service/model`. Silent about a model means it takes every level. */
  const thinks = new Map<string, { reasoning?: boolean; reasoning_efforts?: string[]; can_disable_reasoning?: boolean }>();
  async function modelRows(fresh = false) {
    if (!fresh && models && Date.now() - models.at < 5 * 60_000) return models.rows;
    const r = await ask(ctx, 'model.options'); const now = Date.now();
    const rows = (r.providers as any[]).filter((p) => p.authenticated).map((p) => {
      const no = new Set(p.unavailable_models ?? []); const known = seen.get(p.slug) ?? new Map<string, number>(); seen.set(p.slug, known);
      const listed = (p.models as any[]).map((m) => (typeof m === 'string' ? m : m.id)).filter((m) => m && !no.has(m)) as string[];
      if (r.provider === p.slug && r.model && !no.has(r.model) && !listed.includes(r.model)) listed.unshift(r.model);
      for (const m of listed) known.set(m, now); for (const [m, c] of Object.entries(p.capabilities ?? {})) thinks.set(`${p.slug}/${m}`, c as object);
      return { provider: p.slug as string, name: p.name as string, models: [...listed, ...[...known].filter(([m, at]) => !listed.includes(m) && !no.has(m) && now - at < 864e5).map(([m]) => m)] };
    }).filter((p) => p.models.length);
    models = { at: now, rows };
    return rows;
  }
  /** Asks Hermes again before saying no. */
  const offers = async (test: (rows: { provider: string; name: string; models: string[] }[]) => boolean) => { const rows = await modelRows(); return test(rows) ? rows : modelRows(true); };

  app.get('/api/bots', async (c) => c.json(await bots()));
  app.get('/api/bots/:id/avatar', async (c) => {
    const id = c.req.param('id');
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) throw new HttpError(404, 'No picture for that bot', 'no_avatar');
    for (const [ext, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']]) {
      const f = path.join(homeOf(id), 'assets', `avatar.${ext}`);
      if (fs.existsSync(f)) return c.body(new Uint8Array(fs.readFileSync(f)), 200, { 'content-type': mime, 'cache-control': 'private, max-age=86400' });
    }
    throw new HttpError(404, 'No picture for that bot', 'no_avatar');
  });
  app.get('/api/bots/:id', async (c) => {
    const b = await bot(c.req.param('id'));
    const d = await ask(ctx, 'profiles.describe', { name: b.id });
    // The schedule belongs to crons.ts; asking its route keeps one reading of it.
    const crons = await Promise.resolve(app.request('/api/crons', { headers: c.req.raw.headers }, c.env)).then((r) => (r.ok ? r.json() : [])).catch(() => []) as Cron[];
    const groups = skillGroups(b.id);
    // A pin may name a whole kit ("hermes-cli"). Hermes then reports every tool inside that kit as off, which is not true.
    const known = new Set((d.toolsets as any[]).map((t) => t.name)); const pin = d.toolsets_pinned ? configList(b.id, 'platform_toolsets', 'cli') : []; const kit = !pin || pin.some((n) => !known.has(n));
    return c.json({
      bot: b, soul: PRIVATE_BOTS.has(b.id) ? '' : redact(d.soul ?? ''), description: PRIVATE_BOTS.has(b.id) ? 'Belongs to someone else, so it is only listed here.' : redact(d.description ?? ''),
      skills: (d.skills as any[]).map((s) => ({ name: s.name, category: groups.get(s.name) ?? 'general', enabled: !!s.enabled })).sort((x, y) => x.category.localeCompare(y.category) || x.name.localeCompare(y.name)),
      toolsets: (d.toolsets as any[]).map((t) => ({ name: String(t.label || t.name).replace(/^[^\p{L}\p{N}]+/u, ''), description: t.description ?? '', enabled: t.enabled ? true : kit ? null : false, tools: t.tool_count ?? 0 })),
      crons: Array.isArray(crons) ? crons.filter((x) => x.bot === b.id) : [], memory: memoryText(b.id),
    });
  });

  /** Saving skills replaces the whole list in Hermes, so two quick taps must not each start from the same old list. */
  let turn: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(fn: () => Promise<T>): Promise<T> => { const p = turn.then(fn, fn); turn = p.catch(() => {}); return p; };
  async function switchSkill(id: string, name: string, on: boolean) {
    const read = async () => (await ask(ctx, 'profiles.describe', { name: id })).skills as { name: string; enabled: boolean }[]; const same = (a: string) => a.toLowerCase() === name.toLowerCase();
    const skills = await read();
    if (!skills.some((s) => same(s.name))) throw new HttpError(400, 'This bot does not have that skill', 'bad_skill');
    // Names Hermes keeps switched off without listing them here must survive the write.
    const kept = configList(id, 'skills', 'disabled');
    if (!kept) throw new HttpError(409, 'The skill list on the computer is written in a way this app cannot change safely. Switch this one there.', 'config');
    const off = [...new Set([...kept, ...skills.filter((s) => !s.enabled).map((s) => s.name)])].filter((n) => !same(n));
    const r = await ask(ctx, 'profiles.configure', { name: id, disabled_skills: on ? off : [...off, name] });
    if (r.ok === false || r.applied?.skills === false) throw new HttpError(502, 'Hermes did not save that skill', 'not_saved');
    if ((await read()).some((s) => same(s.name) && s.enabled !== on)) throw new HttpError(409, on ? 'Hermes kept that skill off' : 'Hermes always keeps that skill on', 'kept');
  }

  /** A new bot of their own, made by Hermes itself. It shares Hermes' sign-ins but never a Telegram bot, and has no jobs until they give it some. */
  app.post('/api/bots', async (c) => {
    const input = await body(c); const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : ''; const does = typeof input.does === 'string' ? input.does.replace(/\s+/g, ' ').trim() : '';
    if (!/^[\p{L}\p{N}][\p{L}\p{N} .&'-]{0,39}$/u.test(name)) throw new HttpError(400, 'Give it a short name with letters or numbers', 'bad_name');
    if (!does || does.length > 400) throw new HttpError(400, 'Say what it is for, in under 400 letters', 'bad_role');
    const id = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
    if (!id) throw new HttpError(400, 'Use at least one letter from A to Z, or a number, in the name', 'bad_name');
    const taken = (await bots()).some((b) => b.id === id || b.name.toLowerCase() === name.toLowerCase());
    if (taken || fs.existsSync(homeOf(id))) throw new HttpError(409, `There is already a bot called ${name}`, 'taken');
    let r: any;
    try { r = await ctx.gw.rpc('profiles.create', { name: id, description: `${name} - ${does}`, soul: `You are ${name}, one of ${OWNER ? `${OWNER}'s` : "the owner's"} bots in Hermes. Your job: ${does}\n\n${LANGUAGE}\n\nAsk ${OWNER || 'the owner'} before you send, publish, pay or delete anything.\n`, no_alias: true, clone_channels: false }, 60_000); }
    catch (e: any) { if (e?.code === 4062) throw new HttpError(409, 'Hermes does not allow that name. Try another one.', 'refused'); throw new HttpError(504, 'Hermes did not confirm it. Look at the list before you try again.', 'unknown'); }
    ctx.audit(c.var.device?.id ?? null, 'bot.create', id);
    // Hermes looks for new bots every half minute; asking for this one now saves the wait.
    await lifecycle(ctl, 'serve-profile', id).catch(() => null);
    return c.json({ id: String(r?.name ?? id), warnings: (r?.warnings ?? []).length });
  });
  app.patch('/api/bots/:id', async (c) => {
    const b = await bot(c.req.param('id')); const input = await body(c); const change: Record<string, unknown> = {};
    if (b.locked) throw new HttpError(403, 'This bot belongs to someone else, so it is only listed here.', 'private');
    if (input.skill !== undefined) {
      const s = input.skill;
      if (typeof s?.name !== 'string' || typeof s.enabled !== 'boolean') throw new HttpError(400, 'Say which skill, and on or off', 'bad_skill');
      if (Object.keys(input).length > 1) throw new HttpError(400, 'Change one thing at a time', 'one_change');
      await oneAtATime(() => switchSkill(b.id, s.name, s.enabled));
      ctx.audit(c.var.device?.id ?? null, 'bot.edit', `${b.id} skill ${s.enabled ? 'on' : 'off'} ${s.name}`);
      return c.json(b);
    }
    if (input.soul !== undefined) {
      if (typeof input.soul !== 'string' || !input.soul.trim()) throw new HttpError(400, 'The soul cannot be empty', 'empty_soul');
      if (input.soul.length > 60_000) throw new HttpError(400, 'That soul is too long. Keep it under 60,000 characters.', 'too_long');
      if (input.soul.includes(HIDDEN)) throw new HttpError(400, `Something in this soul was hidden as a secret. Edit it on the computer so "${HIDDEN}" does not replace the real text.`, 'hidden_text');
      change.soul = input.soul;
    }
    if (input.description !== undefined) {
      if (typeof input.description !== 'string') throw new HttpError(400, 'The description must be text', 'bad_description');
      if (input.description.includes(HIDDEN)) throw new HttpError(400, `Something in this description was hidden as a secret. Edit it on the computer so "${HIDDEN}" does not replace the real text.`, 'hidden_text');
      change.description = input.description.trim().slice(0, 500);
    }
    if (input.model !== undefined || input.provider !== undefined) {
      const model = String(input.model ?? b.model); const rows = await offers((l) => l.some((r) => (!input.provider || r.provider === input.provider) && r.models.includes(model)));
      const row = input.provider ? rows.find((r) => r.provider === input.provider) : rows.find((r) => r.provider === b.provider && r.models.includes(model)) ?? rows.find((r) => r.models.includes(model));
      if (!row?.models.includes(model)) throw new HttpError(400, 'That model is not available on this computer', 'bad_model');
      Object.assign(change, { model, provider: row.provider, ...(input.confirm === true ? { confirm_expensive_model: true } : {}) });
    }
    if (!Object.keys(change).length) throw new HttpError(400, 'Nothing to change', 'empty');
    if (change.soul) {
      const now = await ask(ctx, 'profiles.describe', { name: b.id });
      const dir = path.join(DATA_DIR, 'backups'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (now.soul) fs.writeFileSync(path.join(dir, `soul-${b.id}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`), now.soul, { mode: 0o600 });
    }
    const r = await ask(ctx, 'profiles.configure', { name: b.id, ...change });
    described.delete(b.id);
    ctx.audit(c.var.device?.id ?? null, 'bot.edit', `${b.id} ${Object.keys(change).join(',')}`);
    if (r.confirm_required) throw new HttpError(409, r.confirm_message || 'That model costs more. Confirm to use it.', 'confirm');
    const failed = Object.entries(r.applied ?? {}).filter(([, ok]) => ok === false).map(([k]) => k);
    if (failed.length || r.ok === false) throw new HttpError(502, `Hermes did not save the ${failed.join(' or ') || 'change'}`, 'not_saved');
    return c.json(await bot(b.id));
  });

  /** Same steps as `hermes -p <bot> gateway stop|start`: the marker first, or the 30 s rescan undoes the change. */
  for (const verb of ['pause', 'resume'] as const) app.post(`/api/bots/:id/${verb}`, async (c) => {
    const id = c.req.param('id');
    if (id === 'default') throw new HttpError(400, 'Hermes cannot be paused here. Every other bot runs inside Hermes.', 'main_bot');
    const b = await bot(id); if (b.locked) throw new HttpError(403, 'This bot belongs to someone else, so it is only listed here.', 'private'); const mark = parkedFile(b.id); const live = await served(ctl);
    if (!live) throw new HttpError(503, 'Hermes is not reachable right now', 'offline');
    if (verb === 'pause') {
      const work = await ctl('active-work', { profile: b.id }).catch(() => null);
      if (!work) throw new HttpError(503, 'Hermes did not say whether this bot is busy, so nothing was changed', 'offline');
      if (work.active_agents > 0) throw new HttpError(409, `${b.name} is in the middle of something. Try again when that finishes.`, 'busy');
      fs.closeSync(fs.openSync(mark, 'a'));
    } else fs.rmSync(mark, { force: true });
    ctx.audit(c.var.device?.id ?? null, `bot.${verb}`, b.id);
    const already = verb === 'pause' ? !live.on.has(b.id) : live.on.has(b.id);
    if (!already) {
      const r = await lifecycle(ctl, verb === 'pause' ? 'unserve-profile' : 'serve-profile', b.id).catch(() => null);
      if (!r || r.error || r.pending) throw new HttpError(504, `Saved. Hermes has not confirmed it yet, so give ${b.name} half a minute.`, 'pending');
    }
    return c.json(await bot(b.id));
  });

  /** The chat's own /model choice, so Telegram and this app always agree on it. */
  const lane = (id: string) => { const t = ctx.topics.get(id); if (!t) throw new HttpError(404, 'That chat is gone', 'no_topic'); if (!t.sessionId) throw new HttpError(409, 'Send something in this chat first, then pick a model', 'no_session'); return { ...t, sessionId: t.sessionId }; };
  /** How hard it thinks in this chat, and the levels this model takes. `sends`: the model stops short of the chosen level, and this is what it gets. */
  const effort = (now: any, model: string, provider: string) => {
    const can = thinks.get(`${provider}/${model}`); if (typeof now?.reasoning_effort !== 'string' || can?.reasoning === false) return null;
    const said = String(now.reasoning_effort || now.reasoning_effort_wire || 'medium'); const wire = String(now.reasoning_effort_wire || '');
    const levels = LEVELS.filter((l) => (l === 'none' ? can?.can_disable_reasoning !== false : can?.reasoning_efforts?.length ? can.reasoning_efforts.includes(l) : l !== 'ultra') || l === said);
    return { level: said, sends: said !== 'none' && wire && wire !== said ? wire : null, levels };
  };
  /** A long chat can go on in a new part, which Hermes only describes under the part it began with. */
  const about = async (sessionId: string) => {
    const now = await ctx.gw.rpc<any>('session.info', { session_id: sessionId }).catch(() => null); if (!now || typeof now.reasoning_effort === 'string') return now;
    return (await ctx.gw.rpc<any>('session.resume', { session_id: sessionId, omit_messages: true }).catch(() => null))?.info ?? now;
  };
  /** Levels chosen while a turn runs. They count from the next message, and until this turn is over Hermes reports the old one (`was`). */
  const chosen = new Map<string, { level: string; was: string; turn: number | null; idleAt?: number }>();
  const waiting = (t: { id: string; turn?: string; turnStartedAt?: number | null }, says: string) => {
    const p = chosen.get(t.id); if (!p) return null; const idle = !t.turn || t.turn === 'idle'; if (idle) p.idleAt ??= Date.now();
    // Hermes needs a moment to take it over once the turn is done.
    if (says === p.was && (idle ? Date.now() - p.idleAt! < 15_000 : t.turnStartedAt === p.turn && !p.idleAt)) return p.level; chosen.delete(t.id); return null;
  };
  app.get('/api/topics/:id/models', async (c) => {
    const t = lane(c.req.param('id'));
    const [rows, now] = await Promise.all([modelRows(), about(t.sessionId)]);
    const model = now?.model || t.model;
    const provider = now?.provider || rows.find((r) => r.models.includes(model))?.provider || '';
    const next = typeof now?.reasoning_effort === 'string' ? waiting(ctx.topics.get(t.id) ?? t, now.reasoning_effort) : null;
    return c.json({ reasoning: model ? effort(next === null ? now : { reasoning_effort: next }, model, provider) : null, current: model ? { model, provider } : null, options: rows.flatMap((r) => r.models.map((m) => ({ model: m, provider: r.provider, name: r.name, label: `${m} (${r.name})` }))) });
  });
  /** Changes one choice of a chat, in the place the chat is now. */
  async function choose(sessionId: string) {
    const at = await ctx.gw.rpc<any>('session.resume', { session_id: sessionId, omit_messages: true }); let fence = { revision: at.revision, generation: at.execution_generation };
    const send = async (operation: string, payload: object, again = true): Promise<any> => {
      try { return await ctx.gw.rpc<any>('session.mutate', { session_id: at.session_id ?? sessionId, request_id: randomUUID(), expected_revision: fence.revision, expected_generation: fence.generation, operation, payload }); }
      // Someone else changed the chat in between. Hermes refused before doing anything, so one fresh try is safe.
      catch (e: any) { if (!again || !['revision_conflict', 'stale_generation'].includes(e?.reason) || e.data?.revision == null) throw e; fence = { revision: e.data.revision, generation: e.data.execution_generation ?? fence.generation }; return send(operation, payload, false); }
    };
    return send;
  }
  const unsaved = (e: any, what: string) => { if (e instanceof HttpError) return e; console.error('[hermes] session.mutate', e?.reason ?? 'failed'); return e?.reason === 'model_resolution_failed' ? new HttpError(409, 'Hermes could not switch to that model. Its sign-in may have run out.', 'model_failed') : new HttpError(503, `Hermes did not confirm the change. Check the ${what} in a moment.`, 'hermes'); };
  app.post('/api/topics/:id/model', async (c) => {
    const t = lane(c.req.param('id')); const input = await body(c); const model = String(input.model ?? ''); const provider = String(input.provider ?? '');
    const has = (l: { provider: string; models: string[] }[]) => l.some((r) => r.provider === provider && r.models.includes(model));
    if (!has(await offers(has))) throw new HttpError(400, 'That model is not available on this computer', 'bad_model');
    try {
      const send = await choose(t.sessionId); const pick = (token?: string) => send('model', { model, provider, ...(token ? { confirm: token } : {}) });
      let r = await pick();
      if (r.status === 'confirmation_required') {
        if (input.confirm !== true) throw new HttpError(409, r.confirm_message || 'That model costs more. Confirm to use it.', 'confirm');
        r = await pick(String(r.confirm));
        if (r.status === 'confirmation_required') throw new HttpError(409, r.confirm_message || 'Hermes asked again. Try once more.', 'confirm');
      }
      ctx.audit(c.var.device?.id ?? null, 'topic.model', `${t.id} ${provider}/${model}`); ctx.topics.touch(t.id);
      return c.json({ ok: true, model: r.model || model });
    } catch (e) { throw unsaved(e, 'model'); }
  });
  /** The chat's own /reasoning choice. */
  app.post('/api/topics/:id/reasoning', async (c) => {
    const t = lane(c.req.param('id')); const level = String((await body(c)).level ?? ''); if (!(LEVELS as readonly string[]).includes(level)) throw new HttpError(400, 'Hermes has no such level', 'bad_level');
    try { await (await choose(t.sessionId))('reasoning', { effort: level }); } catch (e) { throw unsaved(e, 'reasoning'); }
    ctx.audit(c.var.device?.id ?? null, 'topic.reasoning', `${t.id} ${level}`);
    const now = await about(t.sessionId); const took = now?.reasoning_effort === level; const wire = took ? now.reasoning_effort_wire : ''; const at = ctx.topics.get(t.id);
    if (took || typeof now?.reasoning_effort !== 'string') chosen.delete(t.id); else chosen.set(t.id, { level, was: now.reasoning_effort, turn: at?.turnStartedAt ?? null });
    return c.json({ level, sends: level !== 'none' && wire && wire !== level ? wire : null });
  });

  app.get('/api/models', async (c) => c.json(await modelRows()));

  app.get('/api/system', async (c) => {
    const [live, status] = await Promise.all([served(ctl), ctl('status').catch(() => null)]);
    const pid = live?.id.pid ?? null; const up = live ? Date.now() - live.id.start_time * 10 : NaN; // centiseconds since 1970
    const names = new Map((await bots().catch(() => [])).map((b) => [b.id, b.name]));
    // Entries left by an older process describe platforms that are no longer running.
    const platforms = Object.entries((status?.platforms ?? {}) as Record<string, any>).filter(([, p]) => p.writer_pid === pid).map(([k, p]) => {
      const [platform, who] = k.includes(':') ? k.split(':').reverse() : [k, 'default'];
      return { name: `${platform[0].toUpperCase()}${platform.slice(1)} (${names.get(who) ?? who})`, state: String(p.state) };
    });
    const d = fs.statfsSync(HERMES_HOME); const gb = (n: number) => Math.round((n * d.bsize) / 1e8) / 10;
    let build = 'dev'; try { build = String(fs.statSync(path.join(DIST, 'index.html')).mtimeMs | 0); } catch {}
    return c.json({
      gateway: { state: live ? String(status?.gateway_state ?? live.id.state) : 'down', pid, uptimeMs: up > 0 && up < 3650 * DAY ? up : null, version: live?.id.code_version ?? null },
      platforms, disk: { freeGb: gb(d.bavail), totalGb: gb(d.blocks) }, app: { uptimeMs: Math.round(process.uptime() * 1000), build },
    });
  });

  app.get('/api/usage', async (c) => {
    // Past 90 days the history read stops being quick, and it would hold up the live chat.
    const days = Math.min(90, Math.max(1, Math.floor(Number(c.req.query('days'))) || 30));
    const rows = (await ask(ctx, 'profiles.list')).profiles as any[]; const u = usage(days, rows.map((p) => p.name));
    const sum = <K>(into: Map<K, any>, k: K, v: Record<string, any>) => { const r = into.get(k); if (!r) into.set(k, { ...v }); else for (const f of ['tokens', 'turns']) if (f in v) r[f] += v[f]; };
    const perDay = new Map<number, any>(); const perTopic = new Map<string, any>(); const perModel = new Map<string, any>();
    const start = dayOf(u.from);
    for (let i = days - 1; i >= 0; i--) perDay.set(start + i, { tokens: 0, turns: 0 });
    for (const [id, t] of u.bots) {
      for (const [d, v] of t.days) sum(perDay, d, v);
      if (id === 'default') for (const [k, v] of t.topics) sum(perTopic, k, v);
      for (const [m, tokens] of t.models) sum(perModel, m, { tokens });
    }
    const big = (a: { tokens: number }, b: { tokens: number }) => b.tokens - a.tokens; const n = Math.round;
    return c.json({
      days: [...perDay].sort((a, b) => b[0] - a[0]).map(([d, v]) => ({ date: dayName(d), tokens: n(v.tokens), turns: v.turns })),
      byBot: rows.map((p) => ({ id: p.name, name: p.display_name || whoIs(p).name, tokens: n(u.bots.get(p.name)!.tokens) })).sort(big),
      byTopic: [...perTopic].map(([k, v]) => ({ topicId: ['cron', 'other', 'telegram'].includes(k) ? null : k, name: v.name, turns: v.turns, tokens: n(v.tokens) })).filter((t) => t.tokens).sort(big),
      byModel: [...perModel].map(([model, v]) => ({ model, tokens: n(v.tokens) })).filter((m) => m.tokens).sort(big),
    } satisfies Usage);
  });
}
