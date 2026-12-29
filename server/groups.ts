import { createHash, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import type { Card, GroupMember, GroupSetup, GroupTurn, Message, Topic, TurnState } from '../shared/types.ts';
import { readPointer, type Re } from '../shared/reply.ts';
import { body } from './body.ts';
import { PRIVATE_BOTS } from './config.ts';
import { redact } from './bots.ts';
import { HttpError } from './cards.ts';
import type { Ctx, Env } from './ctx.ts';
import { cleanAssistant, preview } from './hermes/clean.ts';
import { RpcError, type GatewayLink, type GwEvent } from './hermes/link.ts';
import { toolLabel } from './hermes/tools.ts';

/** Hermes' own group chats: several bots and the owner in one room. Hermes decides who speaks when and keeps the record; this keeps a copy of it to show, and one line to follow it by. */
export const isGroup = (id: string) => id.startsWith('group:');
export const MIN = 2, MOST = 6;
/** All that is said here goes in one thread, or a bot would not know what came before. */
const THREAD = 'main';
/** Between two answers there is a moment in which nobody is working yet. */
const LULL = 20_000;
const PURPOSE = 'A group chat in the Hermes app between the user and some of their own bots.';
const NOTES = `Answer in the language the user writes in, and keep it as short as a chat message.
To hand something to a teammate or ask one, write their handle with a space or a comma after it, like "@name , can you check this?". A handle followed by a full stop, colon, dash or underscore reaches nobody.
Only call a teammate when their answer is needed. Say what you did yourself instead of repeating what someone else said.`;

/** A bot as the rest of the app knows it. `bot` is its name in Hermes, `id` its own chat here. */
export interface Person { bot: string; id: string; name: string; role: string; paused: boolean }
interface Seat { member_id: string; profile: string; handle: string; display_name?: string; [k: string]: unknown }
/** `again` and `skip` are only what Hermes still allows for it. `drop`: too late to let go of this one alone, only by a stop. */
interface Stuck { task: string; member: string; generation: number; name: string; again: boolean; skip: boolean; drop: boolean }
interface Room { id: string; topicId: string; name: string; members: Seat[]; revision: number; seq: number; made: number; known: boolean; acting: { bot: string; doing: string | null; /** Not still waiting for its turn. */ on: boolean }[]; stuck: Stuck[]; sending: number; most: number; sync: Promise<void> | null; again: boolean; shown: string; /** Asked for an answer again after this line of the record. */ retried: number | null }
interface Line { seq: number; event_id: string; kind: string; at: number; bot: string | null; name: string | null; text: string; talk: string | null; state: string | null; /** The message of this app that it was, if it was one. */ client: string | null }

/** Hermes files what the owner writes under a name made from ours, so one of our messages is found in the record without comparing words. */
export const eventOf = (clientId: string) => `user:${createHash('sha256').update(clientId).digest('hex')}`;
const CALLED = /@([A-Za-z0-9][A-Za-z0-9._:-]*)/g;
/** Nobody is called by a name inside a quote. The mark that stops it is not seen, and comes off again when shown. */
const HUSH = '\u200b'; const hush = (t: string) => t.replace(/@(?=[A-Za-z0-9])/g, `@${HUSH}`);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Named = { handle: string; name: string; bot: string };
/** Turns every way of calling a bot into the one that Hermes hears: its full name, its short name in Hermes, or its handle with a full stop stuck to it. */
export function address(text: string, people: Named[]): string {
  // Two may share a name. What Hermes itself listens to comes first, then the first of them.
  const to = new Map<string, string>(); for (const k of ['handle', 'bot', 'name'] as const) for (const p of people) if (!to.has(p[k].toLowerCase())) to.set(p[k].toLowerCase(), p.handle); if (!to.size) return text;
  const words = [...to.keys()].sort((a, b) => b.length - a.length).map(escaped).join('|');
  return text.replace(new RegExp(`@(${words})(?![\\p{L}\\p{N}]|[._-]+[\\p{L}\\p{N}])([.:_-]+)?`, 'giu'), (_all, w: string, end?: string) => `@${to.get(w.toLowerCase())}${end?.includes(':') ? ',' : ''}`);
}
export function called(text: string, people: { handle: string }[]): string[] {
  const all = [...text.matchAll(CALLED)].map((m) => m[1]); if (all.some((h) => /^(all|everyone)$/i.test(h))) return people.map((p) => p.handle);
  return people.filter((p) => all.some((h) => same(h, p.handle))).map((p) => p.handle);
}
/** A handle becomes the name everywhere but in code. */
export const named = (text: string, people: { handle: string; name: string }[]) => text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((part, i) => (i % 2 ? part : part.replace(CALLED, (all, h: string) => { const end = h.match(/[._:-]+$/)?.[0] ?? ''; const p = people.find((x) => same(x.handle, h)) ?? people.find((x) => same(x.handle, h.slice(0, h.length - end.length))); return p ? `@${p.name}${same(p.handle, h) ? '' : end}` : all; }))).join('');
const QUOTE = /^\[Replying to (?:(.{1,80})'s message|this message): "([\s\S]*?)"\]\n*/;
export function quoted(re: Re): string { const said = hush(re.text).replace(/"\]/g, '”]'); return re.kind === 'you' || !re.who ? `[Replying to this message: "${said}"]` : `[Replying to ${re.who.replace(/["\]\n]/g, ' ')}'s message: "${said}"]`; }
export function unquote(text: string): { re: Re | null; text: string } {
  const m = text.match(QUOTE); const bare = (s: string) => s.replaceAll(HUSH, '');
  if (!m) { const p = readPointer(text); return p ? { re: { ...p.re, text: bare(p.re.text) }, text: bare(p.rest).trimStart() } : { re: null, text: bare(text) }; }
  return { re: { kind: m[1] ? 'assistant' : 'you', who: m[1] ?? 'You', text: bare(m[2]) }, text: bare(text.slice(m[0].length)) };
}
/** A name that an @ can hold, different from everyone else's. */
export function handles(people: { bot: string; name: string }[], taken: string[] = []): string[] {
  const used = new Set(['all', 'everyone', ...taken.map((t) => t.toLowerCase())]);
  return people.map((p) => { const plain = (s: string) => s.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, ''); const base = plain(p.name) || plain(p.bot) || 'bot'; let h = base; for (let n = 2; used.has(h.toLowerCase()); n++) h = n === 2 && plain(p.bot) && !used.has(plain(p.bot).toLowerCase()) ? plain(p.bot) : `${base}-${n}`; used.add(h.toLowerCase()); return h; });
}
/** "Ada, Max and Sam" */
export const listing = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

interface Deps {
  people(): Person[];
  /** The live state the rest of the app reads. */
  turn(topicId: string): { state: TurnState; startedAt: number | null; group?: GroupTurn | null; stopped: boolean };
  changed(topicId: string): void; refresh(topicId: string): void; rebuild(): void; forgotten(topicId: string): void;
  topic(id: string): Topic | null;
  unsent(clientId: string): void;
  known(category: unknown): boolean;
}

export function createGroups(app: Hono<Env>, ctx: Omit<Ctx, 'topics'>, deps: Deps, dial: (() => GatewayLink) | null) {
  const { db, bus } = ctx; const rooms = new Map<string, Room>(); let line: GatewayLink | null = null;
  let caps: { why: GroupSetup['why']; seats: Set<string>; methods: Set<string> } = { why: 'wait', seats: new Set(), methods: new Set() };
  const q = {
    save: db.prepare('INSERT INTO groups(room_id,name,members,revision,seq,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(room_id) DO UPDATE SET name=excluded.name,members=excluded.members,revision=excluded.revision,seq=excluded.seq'),
    add: db.prepare('INSERT OR IGNORE INTO group_log(room_id,seq,event_id,kind,at,bot,name,text,talk,state,client) VALUES(?,?,?,?,?,?,?,?,?,?,?)'),
    lastAt: db.prepare('SELECT max(at) a FROM group_log WHERE room_id=?'),
    asked: db.prepare("SELECT * FROM group_log WHERE room_id=? AND kind='message.user' AND (state IS NULL OR state<>'job') ORDER BY seq DESC LIMIT 1"),
    since: db.prepare("SELECT * FROM group_log WHERE room_id=? AND seq>? AND kind IN ('room.activity','room.stop_requested','room.continued','room.members_changed') ORDER BY seq"),
    said: db.prepare("SELECT * FROM group_log WHERE room_id=? AND seq>? AND kind IN ('message.member','turn.failed','turn.deferred') ORDER BY seq"),
    page: db.prepare("SELECT * FROM group_log WHERE room_id=? AND at<? AND text<>'' ORDER BY at DESC LIMIT ?"),
    last: db.prepare("SELECT * FROM group_log WHERE room_id=? AND kind IN ('message.user','message.member') ORDER BY seq DESC LIMIT 1"),
    fresh: db.prepare("SELECT count(*) n FROM group_log WHERE room_id=? AND (kind='message.member' OR state IN ('job','ask')) AND at>?"),
    gone: db.prepare("SELECT state s FROM group_log WHERE room_id=? AND kind='room.members_changed' AND state IS NOT NULL ORDER BY seq"),
    joined: db.prepare('SELECT client_id c FROM sent WHERE joined=?'),
    held: db.prepare("SELECT client_id,text,re FROM sent WHERE topic_id=? AND state='held' ORDER BY at, rowid"),
  };
  for (const r of db.prepare('SELECT * FROM groups').all() as any[]) rooms.set(`group:${r.room_id}`, { ...blank(r.room_id), name: r.name, members: JSON.parse(r.members), revision: r.revision, seq: r.seq, made: r.created_at, known: true });
  function blank(id: string): Room { return { id, topicId: `group:${id}`, name: 'Group', members: [], revision: 0, seq: 0, made: Date.now(), known: false, acting: [], stuck: [], sending: 0, most: 5, sync: null, again: false, shown: '', retried: null }; }
  const save = (r: Room) => q.save.run(r.id, r.name, JSON.stringify(r.members), r.revision, r.seq, r.made);
  const need = (topicId: string) => { const r = rooms.get(topicId); if (!r) throw new HttpError(404, 'That group is not here any more', 'no_topic'); return r; };

  // ---- who is who ----------------------------------------------------------
  const person = (bot: string) => deps.people().find((p) => p.bot === bot);
  const nameOf = (s: Seat) => person(s.profile)?.name ?? s.display_name ?? s.handle;
  const chatOf = (bot: string) => person(bot)?.id ?? `bot:${bot}`;
  const cast = (r: Room): (Named & { seat: Seat })[] => r.members.map((s) => ({ seat: s, bot: s.profile, handle: s.handle, name: nameOf(s) }));
  const seatOf = (r: Room, member: unknown) => r.members.find((s) => s.member_id === member);
  const who = (r: Room, member: unknown) => { const s = seatOf(r, member); return s ? nameOf(s) : person(String(member))?.name ?? String(member ?? 'A bot'); };

  // ---- the line --------------------------------------------------------------
  /** Nothing but group calls ever goes over this line: it may speak for every bot, so what is said on it stays this narrow. */
  function rpc<T = any>(method: `groups.${string}`, params: Record<string, unknown> = {}): Promise<T> { return line ? line.rpc<T>(method, params) : Promise.reject(new Error('Hermes is not reachable right now')); }
  const can = (m: string) => caps.methods.has(`groups.${m}`);
  function connect() {
    if (!dial) return;
    if (line) { if (caps.why === 'old') { line.stop(); line = null; } else return; }
    const l = dial(); line = l; let faults = 0;
    l.on('up', () => { faults = 0; void hello(l); });
    l.on('down', () => { if (line === l && caps.why === null) caps = { ...caps, why: 'wait' }; });
    l.on('fault', (e: Error) => { if (line !== l || ctx.gw.state !== 'live') return; if (/bootstrap|scope|parameters/i.test(e.message)) caps = { ...caps, why: 'old' }; else if (++faults > 2) caps = { ...caps, why: 'off' }; });
    l.on('event', (e: GwEvent) => { if (e.type !== 'groups.changed') return; const ids = e.payload?.room_ids; if (!Array.isArray(ids) || !ids.length) return void survey(); if (ids.some((i: string) => !rooms.has(`group:${i}`))) void survey(); for (const i of ids) { const r = rooms.get(`group:${i}`); if (r) void sync(r); } });
    l.on('request', (f: any) => l.decline(f.id, 'This app does not take passwords or secrets'));
    l.start();
  }
  async function hello(l: GatewayLink) {
    try {
      const c = await rpc('groups.capabilities');
      caps = { why: c.driver ? null : 'off', seats: new Set(c.seatable_profiles ?? []), methods: new Set(c.methods ?? []) };
    } catch (e) {
      // A Hermes from before groups does not know the word. It is asked again once it has been restarted.
      if (e instanceof RpcError && (e.code === -32601 || /unknown_method/.test(e.reason))) { caps = { why: 'old', seats: new Set(), methods: new Set() }; l.stop(); } else caps = { ...caps, why: 'off' };
      return;
    }
    await survey(); redeliver();
    // Whatever changed while the line was down is in the record, but nobody announces it again.
    for (const r of rooms.values()) void sync(r);
  }

  // ---- keeping up ------------------------------------------------------------
  let looking: Promise<void> | null = null; let more = false;
  function survey(): Promise<void> { if (looking) { more = true; return looking; } looking = (async () => { do { more = false; await look(); } while (more); })().catch((e) => console.error('[groups] list', (e as Error).message)).finally(() => { looking = null; }); return looking; }
  async function look() {
    if (line?.state !== 'live') return;
    const at = Date.now(); const all: any[] = [];
    for (let offset: number | null = 0; offset != null;) { const p: any = await rpc('groups.list', { limit: 100, offset }); all.push(...(p.rooms ?? [])); offset = typeof p.next_offset === 'number' && p.next_offset > offset ? p.next_offset : null; }
    // A room with a bot of someone else's in it is not read either.
    for (let i = all.length - 1; i >= 0; i--) if ((all[i].members ?? []).some((m: Seat) => PRIVATE_BOTS.has(m.profile))) all.splice(i, 1);
    let moved = false; const here = new Set(all.map((x) => `group:${x.room_id}`));
    for (const x of all) { const r = rooms.get(`group:${x.room_id}`) ?? blank(x.room_id); const isNew = !rooms.has(r.topicId); rooms.set(r.topicId, r); if (take(r, x) || isNew) { moved = true; save(r); } if (isNew || (x.latest_seq ?? 0) > r.seq) void sync(r); }
    // One made a moment ago may have come after this list was read.
    for (const r of [...rooms.values()]) if (!here.has(r.topicId) && r.made < at - 5000) { forget(r); moved = true; }
    if (moved) deps.rebuild();
  }
  /** Name and members, as Hermes has them. True when something is different. */
  function take(r: Room, x: any): boolean {
    const was = JSON.stringify([r.name, r.members, r.revision]); if (!r.known && x.created_at) r.made = Math.round(x.created_at * 1000);
    if (typeof x.name === 'string') r.name = x.name; if (Array.isArray(x.members)) r.members = x.members; if (Number.isInteger(x.revision)) r.revision = x.revision;
    return JSON.stringify([r.name, r.members, r.revision]) !== was;
  }
  function forget(r: Room) {
    rooms.delete(r.topicId); for (const t of ['groups', 'group_log']) db.prepare(`DELETE FROM ${t} WHERE room_id=?`).run(r.id);
    for (const t of ['sent', 'notes', 'topic_prefs']) db.prepare(`DELETE FROM ${t} WHERE topic_id=?`).run(r.topicId);
    for (const c of ctx.cards.open()) if (c.topicId === r.topicId) ctx.cards.settle(c.id, 'closed', 'The group was deleted');
    deps.forgotten(r.topicId);
  }
  function sync(r: Room): Promise<void> {
    if (r.sync) { r.again = true; return r.sync; }
    r.sync = (async () => { do { r.again = false; await pull(r); } while (r.again && rooms.has(r.topicId)); })()
      // A room that is gone answers the same as one never made. Only the list can tell.
      .catch((e) => { if (e instanceof RpcError) void survey(); else if (line?.state === 'live') console.error('[groups] read', (e as Error).message); }).finally(() => { r.sync = null; });
    return r.sync;
  }
  async function pull(r: Room) {
    if (line?.state !== 'live' || !rooms.has(r.topicId)) return;
    const first = !r.known; let end: Line | null = null; let got = 0; const posts: Line[] = [];
    for (;;) {
      const p = await rpc('groups.log', { room_id: r.id, since_seq: r.seq, limit: 200 }); if (!rooms.has(r.topicId)) return;
      const events: any[] = p.events ?? []; if (!events.length) break;
      db.exec('BEGIN'); try { for (const e of events) { const l = write(r, e); if (l) { got++; if (l.kind === 'room.activity') { if (l.talk === (q.asked.get(r.id) as Line | undefined)?.event_id) end = l; } else if ((l.kind === 'message.user' && l.state !== 'job') || l.kind === 'room.stop_requested') { end = null; r.retried = null; } else if (l.state === 'job') posts.push(l); } r.seq = e.seq; } save(r); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (!p.has_more) break;
    }
    const s = await rpc('groups.state', { room_id: r.id }); if (!rooms.has(r.topicId)) return;
    const d = s.driver_status ?? {}; const moved = take(r, s.room ?? {}); if (moved || first) { r.known = true; save(r); }
    if (Number.isInteger(d.max_continues)) r.most = d.max_continues;
    r.acting = (d.member_activity ?? []).map((a: any) => ({ on: a.status !== 'queued', bot: seatOf(r, a.member_id)?.profile ?? String(a.member_id), doing: typeof a.tool === 'string' ? toolLabel(a.tool) : null }));
    const lost = new Map<string, Stuck>();
    for (const a of d.pending_actions ?? []) {
      if ((a.kind !== 'retry' && a.kind !== 'discard') || typeof a.task_id !== 'string') continue; const all = a.task_id.startsWith('prepare:');
      const s = lost.get(a.task_id) ?? { task: a.task_id, member: String(a.member_id), generation: Number(a.execution_generation) || 1, name: all ? r.name : who(r, a.member_id), again: false, skip: false, drop: !all }; if (a.kind === 'retry') s.again = true; else { s.skip = true; s.drop = false; } lost.set(s.task, s);
    }
    // A stop would also end the ones still at work, and a paused talk could not go on after it.
    r.stuck = [...lost.values()].map((s) => (s.drop ? { ...s, skip: !r.acting.length && !phase(r).rest } : s));
    approvals(r, (d.pending_actions ?? []).filter((a: any) => a.kind === 'approval'));
    if (got) deps.refresh(r.topicId); else if (moved) deps.rebuild();
    show(r);
    if (!first) for (const l of posts) report(r, l);
    // An answer asked for again comes after Hermes has closed the talk, and nothing closes it a second time.
    if (end) { r.retried = null; if (!first) done(r, end); } else if (r.retried !== null && !r.acting.length && !phase(r).open) { const u = q.asked.get(r.id) as Line | undefined; const late = (q.said.all(r.id, r.retried) as unknown as Line[]).at(-1); if (u && late) { done(r, { ...late, talk: u.event_id, state: 'settled' }, r.retried); r.retried = null; } }
    if (!busy(r)) void flush(r);
  }
  /** One line of Hermes' record, in the words shown here. Lines that say nothing to a reader are kept for what they tell about the state. */
  function write(r: Room, e: any): Line | null {
    const p = e.payload ?? {}; const a = e.actor ?? {}; const l: Line = { seq: e.seq, event_id: String(e.event_id), kind: e.kind, at: 0, bot: null, name: null, text: '', talk: p.discussion_event_id ?? null, state: null, client: null };
    const bot = (id: unknown) => { l.bot = seatOf(r, id)?.profile ?? (typeof a.profile === 'string' ? a.profile : String(id ?? '')); l.name = who(r, id); if (!seatOf(r, id) && typeof a.display_name === 'string') l.name = a.display_name; };
    switch (e.kind) {
      case 'message.user': l.text = String(p.text ?? ''); l.talk = l.event_id; if (/^cron/.test(String(a.id ?? ''))) { l.name = String(a.display_name || 'Scheduled job'); l.state = !/^cron-notice/.test(String(a.id)) && called(l.text, r.members).length ? 'ask' : 'job'; } break;
      case 'message.member': bot(p.member_id); l.text = String(p.text ?? ''); break;
      case 'turn.failed': bot(p.member_id); l.text = `${l.name} could not answer${p.error ? `: ${preview(redact(String(p.error)), 200)}` : ''}`; break;
      case 'turn.deferred': bot(p.member_id); l.text = `${l.name} got stuck and did not answer`; break;
      case 'member.unavailable': l.text = preview(redact(String(p.error ?? 'The bots could not be reached')), 200); break;
      case 'room.members_changed': { const ids = (m: any) => (Array.isArray(m) ? m : []) as Seat[]; const was = ids(p.previous_members), now = ids(p.members); const out = (x: Seat[], y: Seat[]) => x.filter((s) => !y.some((t) => t.member_id === s.member_id)).map(nameOf); const joined = out(now, was), left = out(was, now); /* Hermes takes someone back only under the handle they had. */ l.state = JSON.stringify(was.map((s) => ({ member_id: s.member_id, profile: s.profile, handle: s.handle }))); l.text = [joined.length ? `${listing(joined)} joined` : '', left.length ? `${listing(left)} left` : ''].filter(Boolean).join(', '); break; }
      case 'room.activity': l.state = String(p.status ?? ''); break;
      case 'room.stop_requested': l.text = phase(r).open ? 'Stopped' : ''; break;
      case 'room.continued': break;
      default: return null;
    }
    // Everyone may pass. Without a word about it, that looks like nothing happened.
    if (e.kind === 'room.activity' && l.state === 'settled') { const u = q.asked.get(r.id) as Line | undefined; if (u && l.talk === u.event_id && !q.said.all(r.id, u.seq).length) l.text = 'No one had anything to add'; }
    // Pages are cut by time, so no two lines of a group may share a moment.
    l.at = Math.max(Math.round(Number(e.created_at) * 1000) || Date.now(), Number((q.lastAt.get(r.id) as { a: number | null }).a ?? 0) + 1);
    if (l.kind === 'message.user' && !l.state) { r.sending = 0; l.client = (db.prepare("SELECT client_id c FROM sent WHERE topic_id=? AND state<>'sent'").all(r.topicId) as { c: string }[]).find((s) => eventOf(s.c) === l.event_id)?.c ?? null; if (l.client) db.prepare("UPDATE sent SET state='sent', error=NULL WHERE client_id=?").run(l.client); }
    q.add.run(r.id, l.seq, l.event_id, l.kind, l.at, l.bot, l.name, l.text, l.talk, l.state, l.client);
    return l;
  }

  // ---- where the talk stands -------------------------------------------------
  /** `open`: the last message has not been talked out. `rest`: it was cut off at the most answers and can go on from `rest`. */
  function phase(r: Room): { open: boolean; at: number; moved: number; rest: string | null } {
    const u = q.asked.get(r.id) as Line | undefined; if (!u) return { open: false, at: 0, moved: 0, rest: null };
    let open = true, rest: string | null = null, at = u.at, moved = u.at, n = 0;
    for (const l of q.since.all(r.id, u.seq) as unknown as Line[]) {
      if (l.kind === 'room.stop_requested') { open = false; rest = null; } else if (l.kind === 'room.members_changed') rest = null;
      else if (l.talk !== u.event_id) continue;
      else if (l.kind === 'room.continued') { open = true; rest = null; at = l.at; n++; } else { open = false; rest = l.state === 'bounded' ? u.event_id : null; }
      moved = l.at;
    }
    const s = q.said.all(r.id, u.seq) as unknown as Line[]; if (s.length) moved = Math.max(moved, s.at(-1)!.at);
    return { open, at, moved, rest: rest && n < r.most && can('continue') ? rest : null };
  }
  const waiting = (r: Room) => ctx.cards.open().some((c) => c.topicId === r.topicId && c.source === 'approval' && c.state === 'open');
  function busy(r: Room): boolean { const now = Date.now(); if (r.acting.length || now - r.sending < LULL) return true; const p = phase(r); return p.open && now - p.moved < LULL; }
  function show(r: Room) {
    const t = deps.turn(r.topicId); const p = phase(r); const on = busy(r); const state: TurnState = !on ? 'idle' : waiting(r) ? 'waiting' : 'working';
    const names = new Map(cast(r).map((c) => [c.bot, c.name])); if (!on) t.stopped = false;
    const group: GroupTurn = { who: (r.acting.some((a) => a.on) ? r.acting.filter((a) => a.on) : r.acting).map((a) => ({ id: chatOf(a.bot), name: names.get(a.bot) ?? a.bot, doing: a.doing })), rest: !on && !!p.rest, stuck: r.stuck.map((s) => ({ task: s.task, name: s.name, again: s.again, skip: s.skip })) };
    Object.assign(t, { state, startedAt: on ? Math.max(p.at, r.sending) || Date.now() : null, group });
    const now = JSON.stringify([state, group]); if (now === r.shown) return; r.shown = now; deps.changed(r.topicId);
  }
  function approvals(r: Room, pending: any[]) {
    const now = Date.now(); const ids = new Set<string>();
    for (const a of pending) {
      const p = a.approval ?? {}; const id = `ga:${a.request_id}`; ids.add(id); if (!a.request_id || ctx.cards.get(id)) continue;
      const name = who(r, a.member_id); const choices = (Array.isArray(p.choices) ? p.choices : []).filter((c: unknown) => c === 'once' || c === 'deny'); const say = choices.length ? choices : ['once', 'deny'];
      const cmd = String(p.command ?? ''); const fence = '`'.repeat(Math.max(3, ...[...cmd.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      const card: Card = { id, source: 'approval', topicId: r.topicId, title: p.description ? `${name}: ${p.description}` : `${name} wants to run a command`, body: cmd ? `${fence}sh\n${cmd}\n${fence}` : '', media: [], actions: say.map((c: string, i: number) => ({ id: `c${i}`, label: c === 'once' ? 'Allow once' : 'Deny', style: c === 'deny' ? 'danger' : 'primary', kind: 'press' })), state: 'open', result: null, needsYou: true, liveUntil: null, snoozedUntil: null, createdAt: now, updatedAt: now };
      ctx.cards.upsert(card, { choices: say, group: { room_id: r.id, member_id: a.member_id, task_id: a.task_id, execution_generation: a.execution_generation, request_id: a.request_id } });
    }
    for (const c of ctx.cards.open()) if (c.topicId === r.topicId && c.id.startsWith('ga:') && c.state !== 'late' && !ids.has(c.id)) ctx.cards.settle(c.id, 'closed', deps.turn(r.topicId).stopped ? 'Stopped' : 'No longer waiting');
  }
  /** The talk is over: one alert for all of it, not one for every bot. */
  function done(r: Room, end: Line, after?: number) {
    const topic = deps.topic(r.topicId); const s = ctx.settings.get(); const u = q.asked.get(r.id) as Line | undefined; if (!u || end.talk !== u.event_id || end.at < Date.now() - 10 * 60_000) return;
    const from = after ?? (q.since.all(r.id, u.seq) as unknown as Line[]).filter((l) => l.kind === 'room.continued').at(-1)?.seq ?? u.seq; const said = (q.said.all(r.id, from) as unknown as Line[]); const replies = said.filter((l) => l.kind === 'message.member'); const last = replies.at(-1) ?? said.at(-1); if (!last) return;
    const paused = end.state === 'bounded'; const failed = !replies.length; if (topic?.muted || s.notifyReplies === 'never' || (s.notifyReplies === 'long' && end.at - u.at < 20_000 && !failed && !paused)) return;
    const words = failed ? last.text : `${last.name}: ${preview(cleanAssistant(shown(r, last.text)).text, 240) || 'Sent a file'}`;
    void ctx.push.notify({ title: `${r.name}${paused ? ' paused' : replies.length > 1 ? `: ${replies.length} replies` : ''}`, body: paused ? `${words}\nOpen to let them go on` : words, privateBody: failed ? 'No one could answer' : 'Tap to read it', url: `/t/${encodeURIComponent(r.topicId)}`, tag: `reply:${r.topicId}` });
  }

  /** A scheduled job wrote here, and no bot has to say anything about it. */
  function report(r: Room, l: Line) {
    const s = ctx.settings.get(); if (l.at < Date.now() - 10 * 60_000 || deps.topic(r.topicId)?.muted || s.notifyReplies === 'never') return;
    void ctx.push.notify({ title: r.name, body: `${l.name}: ${preview(cleanAssistant(shown(r, l.text)).text, 240)}`, privateBody: 'Tap to read it', url: `/t/${encodeURIComponent(r.topicId)}`, tag: `reply:${r.topicId}` });
  }

  // ---- what is shown ---------------------------------------------------------
  /** The other messages that went out in this one, so a phone that never heard back knows they did. */
  const along = (client: string) => { const l = q.joined.all(client) as { c: string }[]; return l.length ? { also: l.map((x) => x.c) } : {}; };
  const shown = (r: Room, text: string) => named(text, cast(r));
  function message(topicId: string, l: Line, media: (paths: string[], at: number, id: string) => Message['media']): Message {
    const r = need(topicId); const id = `g:${r.id}:${l.seq}`; const base = { id, topicId, at: l.at, media: [], via: 'app' as const };
    if (l.kind === 'message.user') { const u = unquote(l.text); const text = shown(r, u.text); const re = u.re ? { re: { ...u.re, text: shown(r, u.re.text).slice(0, 400) } } : {}; return l.state ? { ...base, role: 'assistant', text, by: { id: '', name: l.name! }, via: 'cron' } : { ...base, role: 'you', text, ...re, ...(l.client ? { clientId: l.client, ...along(l.client) } : {}) }; }
    if (l.kind === 'message.member') { const c = cleanAssistant(l.text); return { ...base, role: 'assistant', text: shown(r, c.text), by: { id: chatOf(l.bot!), name: person(l.bot!)?.name ?? l.name! }, media: media(c.paths, l.at, id) }; }
    return { ...base, role: 'system', text: l.text, ...(/^turn\./.test(l.kind) ? { failed: true } : {}) };
  }

  // ---- sending ---------------------------------------------------------------
  const why = (e: unknown, otherwise: string) => {
    if (e instanceof HttpError) return e; const r = e instanceof RpcError ? e.reason : ''; const m = (e as Error).message;
    if (/membership_busy/.test(r)) return new HttpError(409, 'Wait until they finish, or stop them first.', 'busy'); if (/membership_identity/.test(r)) return new HttpError(409, 'Hermes keeps the names of everyone who was ever in this group, and one of these does not fit. Make a new group with them instead.', 'identity'); if (/membership_conflict/.test(r)) return new HttpError(409, 'The group changed just now. Try again.', 'conflict');
    if (/coordination_required|draining|busy/.test(r)) return new HttpError(502, 'Hermes is busy or restarting. Try again in a moment.', 'hermes'); if (!(e instanceof RpcError)) return new HttpError(502, m, 'hermes');
    return new HttpError(502, otherwise, 'hermes');
  };
  const audience = (text: string, re: Re | null, r: Room) => { const people = cast(r); const t = address(text, people); const to = called(t, people); const by = !to.length && re?.by ? people.find((p) => chatOf(p.bot) === re.by) : null; return { text: by ? `@${by.handle} ${t}` : t, to: by ? [by.handle] : to }; };
  /** Hermes drops the answers in progress when something new is said, so a message waits until the bots are done. */
  async function submit(s: { client_id: string; topic_id: string; text: string; files: string; re: string | null }, now = false): Promise<void> {
    const r = need(s.topic_id); if ((JSON.parse(s.files) as string[]).length) throw new HttpError(400, 'Files cannot be sent to a group yet. Send it to one of the bots instead.', 'no_files');
    if (line?.state !== 'live') throw new HttpError(502, caps.why === 'old' ? 'Update Hermes to use groups' : 'Hermes is not reachable right now', 'send_failed');
    if (!now && (busy(r) || q.held.all(r.topicId).length)) { db.prepare("UPDATE sent SET state='held' WHERE client_id=?").run(s.client_id); deps.refresh(r.topicId); return; }
    const re = s.re ? (JSON.parse(s.re) as Re) : null; const text = `${re ? `${quoted(re)}\n\n` : ''}${audience(s.text, re, r).text}`; if (Buffer.byteLength(text) > 60_000) throw new HttpError(400, 'That is too long for a group. Send it in parts.', 'too_long');
    r.sending = Date.now(); show(r);
    // An answer still missing from before is let go now. It could not come any more once this is said, and would stay in the way.
    if (r.stuck.some((x) => !x.task.startsWith('prepare:'))) { await rpc('groups.stop', { room_id: r.id, cancel_id: randomUUID() }).catch((e) => console.error('[groups] let go', e.reason ?? e.message)); r.stuck = []; r.retried = null; r.sending = Date.now(); }
    try { await rpc('groups.send', { room_id: r.id, event_id: s.client_id, payload: { text, thread_id: THREAD } }); } catch (e) {
      // Already in the record under this very id: an earlier try did arrive, or this one did and only the answer was lost.
      if ((db.prepare('SELECT state FROM sent WHERE client_id=?').get(s.client_id) as { state: string } | undefined)?.state !== 'sent' && !(e instanceof RpcError && /event_conflict|already exists/i.test(`${e.reason} ${e.message}`))) { r.sending = 0; show(r); console.error('[groups] send', e instanceof RpcError ? e.reason : (e as Error).message); const sure = e instanceof RpcError || /not reachable/.test((e as Error).message); throw new HttpError(502, e instanceof RpcError ? 'Hermes would not take this message. Nothing was sent.' : (e as Error).message, sure ? 'send_failed' : 'send_unsure'); }
    }
    db.prepare("UPDATE sent SET state='queued' WHERE client_id=? AND state<>'sent'").run(s.client_id); void sync(r);
  }
  const flushing = new Set<string>();
  /** What waited goes out in one message, as long as it is meant for the same bots. */
  async function flush(r: Room) {
    if (flushing.has(r.topicId) || line?.state !== 'live') return; const l = q.held.all(r.topicId) as { client_id: string; text: string; re: string | null }[]; if (!l.length) return; flushing.add(r.topicId);
    try {
      const [one, ...rest] = l; const to = audience(one.text, one.re ? JSON.parse(one.re) : null, r).to.join(); const with1 = []; for (const x of rest) { if (x.re || audience(x.text, null, r).to.join() !== to) break; with1.push(x); }
      if (with1.length) { db.prepare('UPDATE sent SET text=? WHERE client_id=?').run([one, ...with1].map((x) => x.text).join('\n\n'), one.client_id); for (const x of with1) db.prepare("UPDATE sent SET state='sent', joined=? WHERE client_id=?").run(one.client_id, x.client_id); }
      db.prepare("UPDATE sent SET state='sending' WHERE client_id=?").run(one.client_id); await submit(db.prepare('SELECT * FROM sent WHERE client_id=?').get(one.client_id) as any, true);
    } catch (e) { if (db.prepare("UPDATE sent SET state='failed', error=? WHERE client_id=? AND state<>'sent'").run((e as Error).message, l[0].client_id).changes) deps.unsent(l[0].client_id); } finally { flushing.delete(r.topicId); deps.refresh(r.topicId); show(r); }
  }
  /** Half-sent when the app or the line went away. The same id is never taken twice, so sending again is safe. */
  function redeliver() {
    for (const s of db.prepare("SELECT * FROM sent WHERE topic_id LIKE 'group:%' AND state='sending'").all() as any[]) if (rooms.has(s.topic_id)) submit(s, true).catch((e) => { db.prepare("UPDATE sent SET state='failed', error=? WHERE client_id=? AND state='sending'").run((e as Error).message, s.client_id); deps.unsent(s.client_id); });
  }

  // ---- changing a group ------------------------------------------------------
  function pick(bots: unknown, had: Seat[] = [], gone: Seat[] = []): Seat[] {
    const ids = [...new Set((Array.isArray(bots) ? bots : []).map(String))]; if (ids.length < MIN) throw new HttpError(400, 'A group needs at least two bots', 'few'); if (ids.length > MOST) throw new HttpError(400, `${MOST} bots is the most a group can have`, 'many');
    const stay = had.filter((s) => ids.includes(s.profile)); const add = ids.filter((i) => !had.some((s) => s.profile === i)).map((i) => { const p = person(i); if (!p) throw new HttpError(404, 'That bot is not here any more', 'no_bot'); if (p.paused) throw new HttpError(409, `${p.name} is paused. Turn it on first.`, 'bot_paused'); if (!caps.seats.has(i)) throw new HttpError(409, `${p.name} cannot join a group right now`, 'no_seat'); return p; });
    const back = (p: Person) => gone.findLast((s) => s.profile === p.bot); const h = handles(add, [...had, ...gone].map((s) => s.handle));
    return [...stay, ...add.map((p, i) => ({ member_id: back(p)?.member_id ?? p.bot, profile: p.bot, handle: back(p)?.handle ?? h[i], display_name: p.name }))];
  }
  function ready() { if (caps.why || line?.state !== 'live') throw new HttpError(502, caps.why === 'old' ? 'Update Hermes to use groups' : caps.why === 'off' ? 'Restart Hermes to use groups' : 'Hermes is not reachable right now', 'no_groups'); }
  const title = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '');
  const tid = (c: any) => decodeURIComponent(c.req.param('id'));
  app.get('/api/groups', async (c) => {
    if (line?.state === 'live' && caps.why !== 'old') await rpc('groups.capabilities').then((x) => { caps = { why: x.driver ? null : 'off', seats: new Set(x.seatable_profiles ?? []), methods: new Set(x.methods ?? []) }; }).catch(() => {});
    return c.json({ ok: !caps.why, why: caps.why, bots: deps.people().map((p) => ({ id: p.id, bot: p.bot, name: p.name, role: p.role, paused: p.paused, can: caps.seats.has(p.bot) && !p.paused })) } satisfies GroupSetup);
  });
  app.post('/api/groups', async (c) => {
    const b = await body(c); ready(); const members = pick(b.bots); const name = title(b.name) || title(listing(members.map(nameOf)));
    // The app names the room, so a second press or a lost answer finds the first one instead of making another.
    const id = /^[\w-]{16,64}$/.test(String(b.id)) ? String(b.id) : randomUUID();
    const make = () => rpc('groups.create', { room_id: id, name, members }); const made = await make().catch((e) => { if (e instanceof RpcError) throw e; return make(); }).catch((e) => { console.error('[groups] create', e instanceof RpcError ? `${e.reason} ${e.data?.detail ?? ''}` : e.message); throw why(e, 'Hermes did not make the group. Try again.'); });
    const r = rooms.get(`group:${id}`) ?? { ...blank(id) }; rooms.set(r.topicId, r); take(r, made.room ?? { name, members, revision: 1 }); r.known = true; save(r);
    if (deps.known(b.category)) db.prepare('INSERT INTO topic_prefs(topic_id,category) VALUES(?1,?2) ON CONFLICT(topic_id) DO UPDATE SET category=?2').run(r.topicId, b.category);
    if (can('context')) await rpc('groups.context', { room_id: id, event_id: randomUUID(), purpose: PURPOSE, notes: NOTES }).catch((e) => console.error('[groups] notes', e.reason ?? e.message));
    ctx.audit(c.var.device?.id ?? null, 'group.create', r.topicId); deps.rebuild(); void sync(r); return c.json(deps.topic(r.topicId));
  });
  app.put('/api/topics/:id/members', async (c) => {
    const r = need(tid(c)); const b = await body(c); ready(); if (!can('members.update')) throw new HttpError(409, 'Update Hermes to change who is in a group', 'old'); await sync(r); if (busy(r)) throw new HttpError(409, 'Wait until they finish, or stop them first.', 'busy');
    const gone = (q.gone.all(r.id) as { s: string }[]).flatMap((x) => JSON.parse(x.s) as Seat[]).filter((s) => !r.members.some((m) => m.member_id === s.member_id));
    const members = pick(b.bots, r.members, gone); const event_id = randomUUID();
    // A lost answer blocks this for good. It is let go first, which takes Hermes a moment.
    const old = r.stuck.filter((s) => !s.task.startsWith('prepare:')); if (old.length) await rpc('groups.stop', { room_id: r.id, cancel_id: randomUUID() }).catch((e) => { throw why(e, `${old[0].name} is stuck in this group. Skip that answer first.`); });
    const change = async (): Promise<any> => { for (const end = Date.now() + 8000; ;) try { return await rpc('groups.members.update', { room_id: r.id, event_id, expected_revision: r.revision, members }); } catch (e) { if (!old.length || !(e instanceof RpcError && /membership_busy/.test(e.reason))) throw e; if (Date.now() > end) throw new HttpError(409, `${old[0].name} is still stuck in an earlier answer. Try again in a moment.`, 'busy'); await new Promise((ok) => setTimeout(ok, 300)); } };
    const x = await change().catch((e) => { console.error('[groups] members', e.reason ?? e.message); throw why(e, 'Hermes did not change who is in the group'); });
    take(r, x.room ?? {}); save(r); deps.rebuild(); void sync(r); return c.json(deps.topic(r.topicId));
  });
  app.post('/api/topics/:id/continue', async (c) => {
    const r = need(tid(c)); await sync(r); const { rest } = phase(r); if (!rest || busy(r)) throw new HttpError(409, 'There is nothing left to go on with. Write something instead.', 'nothing');
    r.sending = Date.now(); show(r); await rpc('groups.continue', { room_id: r.id, discussion_event_id: rest }).catch((e) => { r.sending = 0; show(r); throw why(e, 'They could not go on. Write something instead.'); }); void sync(r).then(() => { r.sending = 0; show(r); }); return c.json({ ok: true });
  });
  /** An answer that never came back: ask for it again, or go on without it. */
  app.post('/api/topics/:id/again', async (c) => {
    const r = need(tid(c)); const b = await body(c); const s = r.stuck.find((x) => x.task === b.task); if (!s || !(b.skip ? s.skip : s.again)) throw new HttpError(409, 'That is not waiting any more', 'nothing');
    const from = r.seq; await (b.skip && s.drop ? rpc('groups.stop', { room_id: r.id, cancel_id: randomUUID() }) : rpc(b.skip ? 'groups.discard' : 'groups.retry', { room_id: r.id, member_id: s.member, task_id: s.task, execution_generation: s.generation })).catch((e) => { throw why(e, b.skip ? 'Hermes did not let go of it' : `${s.name} did not start again`); }); if (!b.skip) { r.retried = from; r.stuck = r.stuck.filter((x) => x !== s); } void sync(r); return c.json({ ok: true });
  });

  return {
    has: (id: string) => rooms.has(id),
    ids: () => [...rooms.keys()],
    /** For the list of chats. */
    about(id: string): { name: string; members: GroupMember[] } { const r = need(id); return { name: r.name, members: cast(r).map((c) => ({ id: chatOf(c.bot), name: c.name, handle: c.handle, paused: !!person(c.bot)?.paused, ...(person(c.bot) ? {} : { gone: true }) })) }; },
    last(id: string): { role: 'you' | 'assistant'; text: string; at: number } | null { const r = need(id); const l = q.last.get(r.id) as Line | undefined; if (!l) return null; const mine = l.kind === 'message.user' && !l.state; const t = shown(r, mine ? unquote(l.text).text : cleanAssistant(l.text).text); return { role: mine ? 'you' : 'assistant', text: `${mine ? '' : `${person(l.bot ?? '')?.name ?? l.name}: `}${preview(t) || 'Sent a file'}`, at: l.at }; },
    count: (id: string, since: number) => (q.fresh.get(need(id).id, since) as { n: number }).n,
    page: (id: string, before: number, limit: number) => q.page.all(need(id).id, before, limit) as unknown as Line[],
    message, submit, connect,
    /** What is due waits for this line, unless this Hermes has no groups at all: then it is better to say so. */
    away: () => line?.state !== 'live' && caps.why !== 'old',
    find(words: string[], limit: number) {
      if (!words.length) return []; const l = db.prepare(`SELECT * FROM group_log WHERE kind IN ('message.user','message.member') ${words.map(() => "AND text LIKE ? ESCAPE '\\'").join(' ')} ORDER BY at DESC LIMIT ?`).all(...words.map((w) => `%${w.replace(/[%_\\]/g, '\\$&')}%`), limit) as unknown as (Line & { room_id: string })[];
      return l.filter((x) => rooms.has(`group:${x.room_id}`)).map((x) => { const r = need(`group:${x.room_id}`); const t = preview(shown(r, x.kind === 'message.user' ? unquote(x.text).text : cleanAssistant(x.text).text), Number.MAX_SAFE_INTEGER); const i = t.toLowerCase().indexOf(words[0].toLowerCase()); return { topicId: r.topicId, id: `g:${r.id}:${x.seq}`, at: x.at, mine: x.kind === 'message.user' && !x.state, snippet: i > 90 ? `…${preview(t.slice(t.indexOf(' ', i - 60) + 1), 220)}` : preview(t, 220) }; });
    },
    async stop(id: string) { const r = need(id); await rpc('groups.stop', { room_id: r.id, cancel_id: randomUUID() }).catch((e) => { throw why(e, 'Hermes did not confirm the stop'); }); r.sending = 0; void sync(r); },
    async rename(id: string, name: string) { const r = need(id); const n = title(name); if (!n) throw new HttpError(400, 'Give it a name first', 'no_name'); if (n === r.name) return; await rpc('groups.rename', { room_id: r.id, event_id: randomUUID(), name: n }).catch((e) => { throw why(e, 'Hermes did not rename the group'); }); r.name = n; save(r); void sync(r); },
    async remove(id: string) {
      const r = need(id); const cancel_id = randomUUID();
      for (const end = Date.now() + 20_000; ;) try { await rpc('groups.disband', { room_id: r.id, cancel_id }); break; } catch (e) { if (e instanceof RpcError && /stop_pending|disbanding_retry/.test(e.reason) && Date.now() < end) { await new Promise((ok) => setTimeout(ok, 1000)); continue; } console.error('[groups] delete', e instanceof RpcError ? e.reason : (e as Error).message); if (e instanceof RpcError && /not_found|expired/.test(e.reason)) break; throw why(e, 'Hermes did not delete the group. Nothing was changed.'); }
      forget(r);
    },
    async approve(g: any, choice: string): Promise<{ state: Card['state']; result: string | null }> {
      try { await rpc('groups.approve', { ...g, choice }); } catch (e) { if (e instanceof RpcError && /no longer pending|stale|not_found/.test(`${e.reason} ${e.message}`)) return { state: 'closed', result: choice === 'deny' ? 'It had already stopped waiting, so nothing was run' : 'No longer waiting' }; throw e; } finally { const r = rooms.get(`group:${g.room_id}`); if (r) void sync(r); }
      return { state: 'done', result: choice === 'deny' ? 'Denied' : 'Allowed' };
    },
    start() {
      let n = 0;
      setInterval(() => {
        if (line?.state !== 'live') return;
        for (const r of rooms.values()) if (r.acting.length || r.sending || deps.turn(r.topicId).state !== 'idle' || q.held.all(r.topicId).length) void sync(r);
        if (++n % 3 === 0) void survey();
      }, 5000).unref();
    },
  };
}
export type Groups = ReturnType<typeof createGroups>;
