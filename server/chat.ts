import { body } from './body.ts';
import type { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import type { Card, HookEvent, LiveTurn, MediaItem, Message, SearchHit, TimelineItem, TimelinePage, ToolStep, Topic, TopicSession, TurnState } from '../shared/types.ts';
import { ASSISTANT, GROUP_CHAT, HERMES_HOME, OWNER_ID, TOPIC_BOTS, TOPIC_NAMES } from './config.ts';
import { fromHome } from './system.ts';
import type { Ctx, Env, TopicsApi } from './ctx.ts';
import { HttpError } from './cards.ts';
import { pointer, toRe, type Re } from '../shared/reply.ts';
import { yamlText } from './extras.ts';
import { paStore } from './pa.ts';
import { countSince, laneSessions, lastRow, page, planFrom, planNow, routes, search, sessionInfo, topicOfKey, type Row } from './hermes/history.ts';
import { watchAnswers } from './hermes/answered.ts';
import { cleanAssistant, preview, typed } from './hermes/clean.ts';
import type { GwEvent } from './hermes/link.ts';
import { RpcError } from './hermes/link.ts';
import { toolLabel } from './hermes/tools.ts';

interface Lane { topicId: string; sessionId: string; sessionKey: string | null; generation: number; subscribed: boolean; model: string | null; tries: number; retryAt: number }
interface Live { state: TurnState; startedAt: number | null; draft: string; steps: ToolStep[]; note: string | null; plan: LiveTurn['plan']; admission: string | null; stopped: boolean }

const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };
/** Said the way Hermes says it for a file from Telegram, so Hermes knows what to do with it and `cleanUser` takes it out of their words again. */
const told = (m: MediaItem, at: string) => `[The user sent a ${m.kind === 'video' ? 'video' : m.kind === 'audio' ? 'audio' : 'document'}: '${m.name.replace(/['[\]\n]/g, ' ')}'. It is saved at: ${at}. Its contents are not in this message. Open the file yourself before answering, instead of asking the user to paste it.]`;
/** Hermes answers with a code word. They get a sentence. */
const refusal = (e: RpcError) => (/busy|draining|queue_full|starting/.test(e.reason) ? 'Hermes is busy or restarting. Try again in a moment.' : e.reason === 'not_found' ? 'Hermes could not find this chat. Nothing was sent.' : /^[a-z_]+$/.test(e.message) ? 'Hermes would not take this message. Nothing was sent.' : e.message);
const bare = (s: string) => s.replace(/\s*\(Recommended\)/gi, '');
const blank = (): Live => ({ state: 'idle', startedAt: null, draft: '', steps: [], note: null, plan: null, admission: null, stopped: false });
/** How long Hermes waits for an answer. It only says so for chats made here, so a Telegram topic goes by Hermes' own settings. */
function patience(approval: boolean): number {
  let y = ''; try { y = fs.readFileSync(path.join(HERMES_HOME, 'config.yaml'), 'utf8'); } catch {}
  const n = Number((approval ? yamlText(y, ['approvals', 'timeout']) : yamlText(y, ['clarify', 'timeout']) ?? yamlText(y, ['agent', 'clarify_timeout'])) ?? NaN);
  return !Number.isFinite(n) || (approval && n <= 0) ? (approval ? 300 : 90) : n > 0 ? n : Infinity;
}
/** A fence no run of backticks inside the command can close, so the whole command is always on show. */
const fenced = (cmd: string) => { const f = '`'.repeat(Math.max(3, ...[...cmd.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${f}sh\n${cmd}\n${f}`; };
/** What Hermes may ask a chat made here for, that this app never takes. */
const ASKS: Record<string, string> = { sudo: 'the password of your computer', secret: 'a secret key', 'vault.unlock_prompt': 'your vault password', 'vault.save_login': 'a login to save', 'vault.code': 'a sign-in code' };
const PALETTE = ['#2dd4bf', '#fb923c', '#38bdf8', '#a3e635', '#f472b6', '#fbbf24', '#818cf8', '#4ade80'];

export function createChat(app: Hono<Env>, ctx: Omit<Ctx, 'topics'>): TopicsApi & { start(): void } {
  const { db, bus, gw } = ctx;
  const lanes = new Map<string, Lane>();
  const bySid = new Map<string, Lane>();
  const live = new Map<string, Live>();
  const lastCache = new Map<string, { sid: string; last: Topic['last']; unread: number }>();
  let cached: Topic[] = [];
  // A topic never opened here counts what came since the app first counted, not its whole past.
  db.prepare("INSERT OR IGNORE INTO kv(key,value) VALUES('unread_from',?)").run(String(Date.now()));
  const unreadFrom = Number((db.prepare("SELECT value FROM kv WHERE key='unread_from'").get() as { value: string }).value);

  const turnOf = (id: string) => { let t = live.get(id); if (!t) live.set(id, (t = blank())); return t; };
  const toTurn = (id: string): LiveTurn => { const t = turnOf(id); return { topicId: id, state: t.state, startedAt: t.startedAt, draft: t.draft, steps: t.steps, note: t.note, plan: t.plan }; };
  const emitTurn = (id: string) => { bus.emit({ type: 'turn', turn: toTurn(id) }); touch(id); };

  /** Topic names come from config.json; a name given in the app wins. */
  const roster = () => new Map(Object.entries(TOPIC_NAMES).map(([k, name]) => [k, { name, color: PALETTE[Number(k) % PALETTE.length] }]));

  const newLane = (topicId: string, sessionId: string, sessionKey: string | null): Lane => ({ topicId, sessionId, sessionKey, generation: 0, subscribed: false, model: null, tries: 0, retryAt: 0 });
  /** Lines the topics up with Hermes' own routing. True when a topic is new or has moved to another session. */
  function syncLanes(): boolean {
    let moved = false;
    for (const r of routes()) {
      const id = r.threadId ? `t:${r.threadId}` : 'dm';
      const cur = lanes.get(id);
      if (cur?.sessionId === r.sessionId) continue;
      if (cur) bySid.delete(cur.sessionId);
      const lane = newLane(id, r.sessionId, r.sessionKey);
      lanes.set(id, lane); bySid.set(r.sessionId, lane); lastCache.delete(id); moved = true;
    }
    for (const r of db.prepare('SELECT session_id FROM app_topics WHERE archived=0').all() as { session_id: string }[]) {
      const id = `app:${r.session_id}`;
      if (!lanes.has(id)) { const lane = newLane(id, r.session_id, null); lanes.set(id, lane); bySid.set(r.session_id, lane); moved = true; }
    }
    return moved;
  }

  /** Safe to repeat: Hermes keeps one seat per connection, and each call makes it look again at what is still waiting. */
  async function resume(lane: Lane) {
    const r = await gw.rpc('session.resume', { session_id: lane.sessionId, omit_messages: true });
    if (lanes.get(lane.topicId) !== lane) return null;
    if (r.session_id && r.session_id !== lane.sessionId) bySid.set(r.session_id, lane);
    lane.generation = r.execution_generation ?? lane.generation;
    lane.model = r.info?.model ?? lane.model;
    for (const q of r.open_requests ?? []) refuse(q);
    return r;
  }
  async function subscribe(lane: Lane) {
    if (lane.subscribed || gw.state !== 'live') return;
    let r: any;
    try { r = await resume(lane); } catch (e) { lane.retryAt = Date.now() + Math.min(300_000, 5000 * 2 ** lane.tries++); throw e; }
    if (!r) return;
    lane.subscribed = true; lane.tries = 0;
    const id = lane.topicId; const t = turnOf(id);
    if (r.running) { if (t.state === 'idle') Object.assign(t, blank(), { state: 'working', startedAt: Date.now() }); try { t.plan = planNow(lane.sessionId); } catch {} }
    else if (t.state !== 'idle') { Object.assign(t, blank()); refreshSoon(id); }
    for (const p of r.prompts ?? []) question(lane, p, false);
    const alive = new Set((r.prompts ?? []).map((p: any) => `q:${p.prompt_id}`));
    if (t.state === 'working' && [...alive].some((i) => ctx.cards.get(i as string)?.state === 'open')) t.state = 'waiting';
    // A question whose prompt vanished while we were away: answered if the turn went on, otherwise late, not lost.
    for (const c of asked(id)) if (!alive.has(c.id)) { if (ctx.cards.priv(c.id).sessionId !== lane.sessionId) ctx.cards.settle(c.id, 'closed', 'This topic has started a new chat since'); else if (r.running) settled(c.id); else late(c.id); }
    bus.emit({ type: 'turn', turn: toTurn(id) });
  }
  const asked = (id?: string) => ctx.cards.open().filter((c) => (c.source === 'question' || c.source === 'approval') && c.state === 'open' && (!id || c.topicId === id));
  async function subscribeAll() {
    const now = Date.now();
    for (const l of [...lanes.values()]) if (!l.subscribed && l.retryAt <= now) { try { await subscribe(l); } catch (e) { console.error('[chat] attach', l.topicId, (e as Error).message); } }
    rebuild();
  }

  let timer: NodeJS.Timeout | null = null;
  function touch(id: string) { lastCache.delete(id); timer ??= setTimeout(() => { timer = null; rebuild(); }, 120); }
  function newest(topicId: string, sessionId: string, readAt: number): { last: Topic['last']; unread: number } {
    const row = lastRow(sessionId); const card = ctx.cards.forTopic(topicId, Number.MAX_SAFE_INTEGER, 1)[0];
    const ev = db.prepare('SELECT title, at FROM events WHERE topic_id=? ORDER BY at DESC LIMIT 1').get(topicId) as { title: string; at: number } | undefined;
    const all: Topic['last'][] = [row && { role: row.role === 'user' ? 'you' : 'assistant', text: preview(row.clean.text) || 'Sent a file', at: row.at }, card ? { role: 'card', text: preview(card.title), at: card.createdAt } : null, ev ? { role: 'card', text: preview(ev.title), at: ev.at } : null];
    // A badge means new since they last looked, so opening the topic always clears it. What still wants an answer lives in Needs you.
    const more = (sql: string) => (db.prepare(sql).get(topicId, readAt) as { n: number }).n;
    return { last: all.filter((x) => !!x).sort((a, b) => b.at - a.at)[0] ?? null, unread: countSince(sessionId, readAt) + more("SELECT count(*) n FROM cards WHERE topic_id=? AND created_at>? AND ((source='cron' AND needs_you=0) OR (needs_you=1 AND state IN ('open','late','failed')))") + more('SELECT count(*) n FROM events WHERE topic_id=? AND at>?') };
  }
  // Read each time, not kept: files also arrive and go by themselves, from the folders Hermes fills.
  const newestFile = db.prepare("SELECT id,name,kind,mime,at FROM files WHERE topic_id=? AND origin<>'you' AND url IS NULL AND stored_path IS NOT NULL ORDER BY at DESC, rowid DESC LIMIT 1");
  const latestFile = (topicId: string) => { const f = newestFile.get(topicId) as NonNullable<Topic['file']> | undefined; return f ? { ...f } : null; };
  function describe(list: Pick<Lane, 'topicId' | 'sessionId' | 'model'>[]): Topic[] {
    const names = roster();
    const prefs = new Map((db.prepare('SELECT * FROM topic_prefs').all() as any[]).map((p) => [p.topic_id, p]));
    const appNames = new Map((db.prepare('SELECT session_id,name FROM app_topics').all() as any[]).map((p) => [`app:${p.session_id}`, p.name]));
    const open = ctx.cards.open(); const paId = paStore(db).get().topic;
    return list.map((l) => {
      const thread = l.topicId.startsWith('t:') ? l.topicId.slice(2) : null;
      const base = thread ? names.get(thread) ?? { name: `Topic ${thread}`, color: PALETTE[Number(thread) % 8] } : l.topicId === 'dm' ? { name: ASSISTANT, color: '#0f766e' } : { name: appNames.get(l.topicId) ?? 'New chat', color: PALETTE[l.sessionId.charCodeAt(8) % 8] };
      const p = prefs.get(l.topicId);
      let c = lastCache.get(l.topicId);
      if (!c || c.sid !== l.sessionId) { c = { sid: l.sessionId, ...newest(l.topicId, l.sessionId, Math.max(p?.read_at ?? 0, unreadFrom)) }; lastCache.set(l.topicId, c); }
      const t = turnOf(l.topicId);
      return { id: l.topicId, kind: thread ? 'topic' : l.topicId === 'dm' ? 'dm' : l.topicId === paId ? 'pa' : 'app', threadId: thread, name: p?.name || base.name, color: p?.color || base.color, sessionId: l.sessionId || null, lockedTo: thread ? TOPIC_BOTS[thread] ?? null : null, model: l.model, turn: t.state, turnStartedAt: t.startedAt, plan: t.state === 'idle' ? null : t.plan, unread: c.unread, openCards: open.filter((x) => x.topicId === l.topicId).length, last: c.last, file: latestFile(l.topicId), pinned: !!p?.pinned, muted: !!p?.muted, notesOnly: !!p?.notes_only } satisfies Topic;
    }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.last?.at ?? 0) - (a.last?.at ?? 0));
  }
  function rebuild() {
    try { syncLanes(); } catch (e) { console.error('[chat] routes', (e as Error).message); return; }
    cached = describe([...lanes.values()]);
    bus.emit({ type: 'topics', topics: cached });
  }

  // ---- live events -------------------------------------------------------
  /** `fresh`: seen as it was asked. One found already waiting has used up time nobody can tell us about. */
  function question(lane: Lane, p: any, fresh = true) {
    const id = `q:${p.prompt_id}`;
    if (ctx.cards.get(id)) return;
    const now = Date.now();
    const approval = p.kind === 'approval'; const limit = p.timeout_s || (fresh ? patience(approval) : null); const until = limit && Number.isFinite(limit) ? now + limit * 1000 : null;
    const words: Record<string, string> = { once: 'Allow once', session: 'Allow this session', always: 'Always allow', deny: 'Deny' };
    const card: Card = {
      id, source: approval ? 'approval' : 'question', topicId: lane.topicId,
      title: approval ? (p.description || 'Hermes wants to run a command') : p.question,
      body: approval && p.command ? fenced(String(p.command)) : '', media: [],
      actions: (p.choices ?? []).map((c: string, i: number) => approval
        ? { id: `c${i}`, label: words[c] ?? c, style: c === 'deny' ? 'danger' : c === 'once' ? 'primary' : 'plain', kind: 'press', confirm: c === 'always' ? 'Hermes will stop asking about commands like this one.' : undefined }
        : { id: `c${i}`, label: c.replace(/\s*\(Recommended\)$/i, ''), style: /\(Recommended\)$/i.test(c) ? 'primary' : 'plain', kind: 'press' }),
      ...(p.multi_select ? { poll: { question: p.question, multi: true, vote: null, options: p.choices.map((c: string, i: number) => ({ id: `c${i}`, label: c })) }, actions: [] } : {}),
      ...(approval ? {} : { reply: { actionId: 'reply', placeholder: 'Type your own answer', sends: true } }),
      state: 'open', result: null, needsYou: true, liveUntil: until, snoozedUntil: null, createdAt: now, updatedAt: now,
    };
    ctx.cards.upsert(card, { promptId: p.prompt_id, generation: p.execution_generation, choices: p.choices ?? [], sessionId: lane.sessionId, approval, deadline: until ?? (limit ? Number.MAX_SAFE_INTEGER : null) });
    const t = turnOf(lane.topicId);
    t.state = 'waiting';
    emitTurn(lane.topicId);
  }
  function late(id: string) {
    const c = ctx.cards.get(id);
    if (!c || c.state !== 'open') return;
    // Approvals are never replayed: a late yes has to become a new request, in words.
    ctx.cards.upsert({ ...c, state: 'late', liveUntil: null, updatedAt: Date.now(), ...(c.source === 'approval' ? { actions: AGAIN } : {}) });
  }
  const AGAIN: Card['actions'] = [{ id: 'again', label: 'Ask Hermes to try again', style: 'primary', kind: 'press' }];
  const inTime = (id: string, at: number) => at < (Number(ctx.cards.priv(id).deadline) || 0) - 2000;
  const halted = new Map<string, number>();
  /** Hermes stopped waiting on this at `at` and does not say why. Before its time was up, someone answered or the turn was stopped. */
  function settled(id: string, at = Date.now()) {
    const c = ctx.cards.get(id);
    if (c?.state !== 'open' || !c.topicId) return;
    if (turnOf(c.topicId).stopped || (halted.get(c.topicId) ?? 0) >= at - 2000) ctx.cards.settle(id, 'closed', 'Stopped');
    else if (inTime(id, at)) ctx.cards.settle(id, 'closed', c.topicId.startsWith('app:') ? 'No longer waiting' : 'Answered in Telegram');
    else late(id);
  }
  /** Hermes' own record of how a question ended, which beats going by the clock. */
  function heard(topicId: string, result: unknown) {
    let r: any; try { r = JSON.parse(String(result)); } catch { return; }
    if (!r?.outcome) return;
    for (const c of asked(topicId)) if (c.source === 'question') {
      const one = r.responses?.find((x: any) => x.question === c.title);
      if (one ? one.user_response != null : r.outcome === 'submitted') ctx.cards.settle(c.id, 'closed', topicId.startsWith('app:') ? 'No longer waiting' : 'Answered in Telegram');
      else if (r.outcome === 'timed_out') late(c.id);
      else if (r.outcome === 'cancelled') ctx.cards.settle(c.id, 'closed', turnOf(topicId).stopped ? 'Stopped' : 'No longer waiting');
    }
  }
  /** A tap on an approval in Telegram is not announced, so ask while one is open. */
  let looking = false;
  async function lookAgain() {
    if (looking || gw.state !== 'live') return;
    looking = true;
    try {
      for (const id of new Set(asked().filter((c) => c.source === 'approval').map((c) => c.topicId!))) {
        const lane = lanes.get(id); const r = lane?.subscribed ? await resume(lane).catch(() => null) : null; const at = Date.now();
        // The grace leaves room for a press made here to report its own result first.
        if (r) for (const c of asked(id)) if (c.createdAt < at - 3000 && !(r.prompts ?? []).some((p: any) => `q:${p.prompt_id}` === c.id)) settleSoon(c.id, at);
      }
    } finally { looking = false; }
  }
  /** Passwords and keys are never typed into this app. A plain no lets Hermes carry on instead of waiting two minutes for nothing. */
  const refused = new Set<string>();
  function refuse(q: { id: string; method: string; params?: any }) {
    if (typeof q?.id !== 'string' || refused.has(q.id)) return;
    refused.add(q.id); gw.decline(q.id, 'This app does not take passwords or secrets');
    const lane = bySid.get(q.params?.session_id); const what = ASKS[q.method]; const now = Date.now();
    if (lane && what) ctx.cards.upsert({ id: `ask:${q.id}`, source: 'approval', topicId: lane.topicId, title: `Hermes asked for ${what}`, body: 'This app never takes passwords or keys, so Hermes went on without it. If the job needs it, do that step on your computer.', media: [], actions: [], state: 'info', result: null, needsYou: false, liveUntil: null, snoozedUntil: null, createdAt: now, updatedAt: now });
  }

  for (const src of ['question', 'approval'] as const) ctx.cards.onPress(src, async ({ card, priv, actionId, input }) => {
    const choices = priv.choices as string[];
    const pick = (a: string) => choices[Number(a.slice(1))];
    const answer = actionId === 'reply' ? input.text?.trim() : actionId === 'vote' ? (input.optionIds ?? []).map(pick).filter(Boolean).join(', ') : actionId === 'again' ? 'again' : pick(actionId);
    if (!answer) throw new Error('Type or pick an answer first');
    const lane = card.topicId ? lanes.get(card.topicId) : null;
    if (!lane) throw new Error('That topic is gone');
    if (actionId !== 'again') {
      // Hermes knows the exact question by id, so asking twice is safe and an answer that got lost on the way still lands.
      const at = Date.now(); let over = priv.sessionId !== lane.sessionId;
      if (!lane.subscribed) await subscribe(lane);
      const r = over ? null : await gw.rpc(priv.approval ? 'approval.respond' : 'clarify.respond', { session_id: priv.sessionId, execution_generation: priv.generation, prompt_id: priv.promptId, ...(priv.approval ? { choice: answer } : { answer }) }).catch((e) => { if (e instanceof RpcError && /stale_generation|unknown_session|session_not_found/.test(e.reason)) { over = true; return null; } throw e; });
      if (r?.status === 'resolved') return { state: 'done', result: priv.approval ? (answer === 'deny' ? 'Denied' : 'Allowed') : bare(answer) };
      const had = !over && inTime(card.id, at);
      if (priv.approval) {
        if (had) return { state: 'closed', result: 'Already answered' };
        if (answer === 'deny') return { state: 'closed', result: 'Hermes had already stopped waiting, so nothing was run' };
        ctx.cards.upsert({ ...ctx.cards.get(card.id)!, actions: AGAIN, liveUntil: null });
        return { state: 'late', result: null };
      }
      if (had && card.state === 'failed') return { state: 'closed', result: 'Hermes already has an answer' };
    }
    const text = priv.approval ? `The approval for this ran out before I answered. If it is still needed, ask me again: ${card.title}` : `Answering your earlier question "${card.title}": ${answer}`;
    await api.send(lane.topicId, { text, clientId: crypto.randomUUID(), asked: true });
    return { state: 'done', result: priv.approval ? 'Asked Hermes to try again' : `${bare(answer)} (sent as a new message)` };
  });

  // The frame does not say who settled it, so give our own press a moment first.
  const settleTimers = new Map<string, NodeJS.Timeout>();
  function settleSoon(id: string, at: number) { if (!settleTimers.has(id)) settleTimers.set(id, setTimeout(() => { settleTimers.delete(id); settled(id, at); }, 1500)); }
  function onEvent(e: GwEvent) {
    if (e.type === 'sessions.changed') { const ids = (e.payload?.changes ?? []).flatMap((c: any) => c.session_ids ?? []) as string[]; const hit = ids.map((i) => bySid.get(i)).filter(Boolean) as Lane[]; if (hit.length) hit.forEach((l) => { touch(l.topicId); if (turnOf(l.topicId).state === 'idle') refreshSoon(l.topicId); }); if (hit.length) answers.soon(); checkRoutes(); return; }
    const lane = bySid.get(e.session_id);
    if (!lane) return;
    if (e.execution_generation) lane.generation = Math.max(lane.generation, e.execution_generation);
    const id = lane.topicId; const t = turnOf(id); const p = e.payload ?? {};
    switch (e.type) {
      case 'message.start':
        if (t.state === 'idle' || t.state === 'queued') { const note = t.note; Object.assign(t, blank(), { state: 'working', startedAt: Date.now(), admission: e.admission_id ?? null, note }); }
        t.draft = ''; emitTurn(id); refreshSoon(id); answers.soon(); break;
      case 'message.delta': t.draft += p.text ?? ''; if (t.state !== 'waiting' && t.state !== 'working') { t.state = 'working'; t.startedAt ??= Date.now(); } bus.emit({ type: 'delta', topicId: id, text: p.text ?? '' }); break;
      case 'tool.start': {
        if (t.draft.trim()) t.note = t.draft.trim();
        t.draft = '';
        if (t.state !== 'working') { t.state = 'working'; t.startedAt ??= Date.now(); }
        const step: ToolStep = { id: p.tool_id, name: p.name, label: toolLabel(p.name, p.args, p.context), startedAt: Date.now(), ms: null, error: false };
        t.steps = [...t.steps.slice(-199), step]; bus.emit({ type: 'step', topicId: id, step }); emitTurn(id); break;
      }
      case 'tool.complete': { if (p.name === 'clarify') heard(id, p.result); if (/^todo/.test(p.name ?? '')) { t.plan = planFrom(p.result); emitTurn(id); } const s = t.steps.find((x) => x.id === p.tool_id); if (s) { s.ms = p.duration_s != null ? Math.round(p.duration_s * 1000) : Date.now() - s.startedAt; s.error = !!p.is_error; bus.emit({ type: 'step', topicId: id, step: { ...s } }); } break; }
      case 'session.usage': if (p.usage?.model) lane.model = p.usage.model; break;
      case 'session.info': if (p.model) lane.model = p.model; break;
      case 'clarify.request': case 'approval.request': question(lane, { ...p, kind: p.kind ?? e.type.split('.')[0] }); break;
      case 'clarify.settled': case 'approval.settled': {
        if (t.state === 'waiting') { t.state = 'working'; emitTurn(id); }
        settleSoon(`q:${p.prompt_id}`, Date.now());
        break;
      }
      // Hermes dropped our backlog and our seat with it.
      case 'session.replay_gap': lane.subscribed = false; lane.retryAt = 0; void subscribe(lane).then(() => refreshSoon(id)).catch((err) => console.error('[chat] attach', id, err.message)); break;
      case 'message.complete': finish(lane, p, e.admission_id); break;
      default: break;
    }
  }
  function finish(lane: Lane, p: any, admissionId?: string) {
    const id = lane.topicId; const t = turnOf(id); const took = t.startedAt ? Date.now() - t.startedAt : 0;
    const said = cleanAssistant(String(p.text ?? p.content ?? '')); const cancelled = p.outcome === 'cancelled';
    const failed = p.outcome && p.outcome !== 'completed';
    const admission = admissionId ?? p.admission_id ?? t.admission;
    if (admission) db.prepare("UPDATE sent SET state='sent' WHERE admission_id=?").run(admission);
    // A message taken out of the queue ends too, while the turn in front of it goes on.
    if (cancelled && t.admission && admission !== t.admission) return;
    const stopped = t.stopped; if (stopped || cancelled) halted.set(id, Date.now());
    answers.soon();
    Object.assign(t, blank()); emitTurn(id); refreshSoon(id, 350);
    const s = ctx.settings.get(); const topic = api.get(id);
    if (stopped || cancelled || (!failed && said.hidden) || topic?.muted || onCall(id) || s.notifyReplies === 'never' || (s.notifyReplies === 'long' && took < 20_000 && !failed)) return;
    void ctx.push.notify({ title: failed ? `${topic?.name}: Hermes hit a problem` : `${topic?.name}: Hermes replied`, body: preview(said.text, 300) || (said.paths.length ? 'Sent a file' : 'Open to see it'), privateBody: failed ? 'The turn did not finish' : 'Tap to read it', url: `/t/${encodeURIComponent(id)}`, tag: `reply:${id}` });
  }
  /** During a call Hermes says the answer out loud; an alert on top would only interrupt. */
  function onCall(id: string) { try { return !!db.prepare("SELECT 1 FROM voice_calls WHERE topic_id=? AND state='live' AND coalesce(alive_at,started_at)>?").get(id, Date.now() - 60_000); } catch { return false; } }
  const refreshers = new Map<string, NodeJS.Timeout>();
  function refreshSoon(id: string, ms = 500) { if (refreshers.has(id)) return; refreshers.set(id, setTimeout(() => { refreshers.delete(id); captureMedia(id); touch(id); bus.emit({ type: 'refresh', topicId: id }); }, ms)); }
  let routeTimer: NodeJS.Timeout | null = null;
  function checkRoutes() {
    routeTimer ??= setTimeout(() => {
      routeTimer = null;
      try { if (syncLanes()) rebuild(); } catch (e) { console.error('[chat] routes', (e as Error).message); return; }
      if (gw.state === 'live' && [...lanes.values()].some((l) => !l.subscribed && l.retryAt <= Date.now())) void subscribeAll();
    }, 1500);
  }

  // ---- timeline ----------------------------------------------------------
  function media(paths: string[], row: Row, topicId: string | null): MediaItem[] {
    return paths.map((p) => {
      const abs = fromHome(p);
      const fid = ctx.files.capture(abs, { topicId, sessionId: row.sessionId, messageId: String(row.id), origin: row.role === 'user' ? 'you' : 'assistant', at: row.at });
      return (fid && ctx.files.media(fid)) || { fileId: '', kind: 'document', name: path.basename(p), mime: 'application/octet-stream', size: null, missing: true };
    });
  }
  function captureMedia(id: string) { const l = lanes.get(id); if (l) for (const r of page([l.sessionId], Number.MAX_SAFE_INTEGER, 6)) if (r.clean.paths.length) media(r.clean.paths, r, id); }
  /** Only its first words go to the phone, enough to know it and find it. */
  const said = (re: Re | null): { re?: Re } => (re ? { re: { ...re, text: re.text.slice(0, 400) } } : {});
  const kept = (s: string | null) => said(s ? JSON.parse(s) : null);
  function toMessage(r: Row, topicId: string | null): Message {
    return { id: `m:${r.id}`, topicId: topicId ?? '', role: r.role === 'user' ? 'you' : 'assistant', text: r.clean.text, ...said(r.clean.quote), at: r.at, media: media(r.clean.paths, r, topicId), via: /^\d+$/.test(String(r.platformId ?? '')) ? 'telegram' : 'app', failed: r.kind === 'failed_turn' || undefined };
  }
  const theirs = (lane: Lane) => (lane.sessionKey ? laneSessions(lane.sessionKey, lane.sessionId) : [lane.sessionId]);
  const answers = watchAnswers(ctx, (id) => { const l = lanes.get(id); return l ? theirs(l) : []; });
  const toEvent = (r: any): HookEvent => ({ id: r.id, source: r.source, type: r.type, title: r.title, body: r.body, url: r.url, severity: r.severity, topicId: r.topic_id, at: r.at, test: !!r.test });
  function timeline(topicId: string, before: number, limit: number, session?: string): TimelinePage {
    const lane = lanes.get(topicId);
    if (!lane) throw new HttpError(404, 'That topic is not in Hermes', 'no_topic');
    let ids = theirs(lane); let from = 0;
    if (session) {
      const i = ids.indexOf(session); const s = i < 0 ? null : sessionInfo(session);
      if (!s) throw new HttpError(404, 'That chat is not in this topic', 'no_session');
      // Reports and alerts belong to no session, so they show with the one that was running when they came.
      const next = i > 0 ? sessionInfo(ids[i - 1]) : null; if (next) before = Math.min(before, Math.max(next.startedAt, s.lastAt + 1));
      from = i === ids.length - 1 ? 0 : s.startedAt; ids = [session];
    }
    const rows = page(ids, before, limit);
    // The page reaches back as far as every list is complete; anything older belongs to the next one.
    const edge = (table: 'cards' | 'events', col: string) => { const t = db.prepare(`SELECT ${col} a FROM ${table} WHERE topic_id=? AND ${col}<? AND ${col}>=? ORDER BY ${col} DESC LIMIT ?`).all(topicId, before, from, limit + 1) as { a: number }[]; return t.length > limit ? t[limit - 1].a : 0; };
    const floor = Math.max(rows.length >= limit ? rows[rows.length - 1].at : 0, edge('cards', 'created_at'), edge('events', 'at')); const since = Math.max(floor, from);
    const items: TimelineItem[] = rows.filter((r) => r.at >= floor).reverse().map((r) => ({ type: 'message', at: r.at, message: toMessage(r, topicId) }));
    for (const c of db.prepare('SELECT json FROM cards WHERE topic_id=? AND created_at<? AND created_at>=?').all(topicId, before, since) as { json: string }[]) { const card = JSON.parse(c.json) as Card; items.push({ type: 'card', at: card.createdAt, card }); }
    for (const e of db.prepare('SELECT * FROM events WHERE topic_id=? AND at<? AND at>=?').all(topicId, before, since)) { const event = toEvent(e); items.push({ type: 'event', at: event.at, event }); }
    const mine = (f: string) => (JSON.parse(f) as string[]).map((x) => ctx.files.media(x)).filter(Boolean) as MediaItem[];
    for (const n of db.prepare('SELECT * FROM notes WHERE topic_id=? AND at<? AND at>=?').all(topicId, before, since) as any[]) items.push({ type: 'message', at: n.at, message: { id: `n:${n.id}`, topicId, role: 'you', text: n.text, ...kept(n.re), at: n.at, media: mine(n.files), via: 'app' } });
    // Sent from here and not in Hermes' history yet. Only the newest page can tell; one that failed stays until they deal with it.
    const now = Date.now(); const left = rows.filter((r) => r.role === 'user').reverse();
    for (const s of db.prepare("SELECT * FROM sent WHERE topic_id=? AND at<? AND at>=? AND state<>'scheduled' AND (state='failed' OR at>=?) ORDER BY at DESC").all(topicId, before, since, before > now ? now - LINGER : now + LINGER) as any[]) {
      const words = norm(typed(s.text)).slice(0, 400); const i = left.findIndex((r) => r.at >= s.at - 5000 && r.at - s.at < LINGER && (words ? norm(r.clean.text).startsWith(words) : /^(Have a look at this\.|$)/.test(norm(r.clean.text))));
      if (i >= 0) { left.splice(i, 1); continue; }
      items.push({ type: 'message', at: s.at, message: { id: `s:${s.client_id}`, clientId: s.client_id, topicId, role: 'you', text: typed(s.text), ...kept(s.re), at: s.at, media: mine(s.files), via: s.via, delivery: s.state } });
    }
    items.sort((a, b) => a.at - b.at);
    return { items, before: rows.length >= limit || floor > from ? floor || null : null };
  }
  const LINGER = 6 * 3600_000;
  const norm = (s: string) => s.replace(/@file:\S+/g, '').replace(/\s+/g, ' ').trim();

  // ---- sending -----------------------------------------------------------
  const inFlight = new Set<string>();
  async function deliver(clientId: string) { inFlight.add(clientId); try { await submit(clientId); } finally { inFlight.delete(clientId); } }
  /** Left half-sent by a restart. Hermes drops a submission id it has already seen, so sending again is safe. */
  function redeliver() { db.prepare("UPDATE sent SET state='failed', error='Not confirmed' WHERE state='sending' AND at<=?").run(Date.now() - 12 * 3600_000); for (const r of db.prepare("SELECT client_id FROM sent WHERE state='sending' AND at>?").all(Date.now() - 12 * 3600_000) as { client_id: string }[]) if (!inFlight.has(r.client_id)) deliver(r.client_id).catch((e) => { console.error('[chat] resend', e.message); unsent(r.client_id); }); }
  /** They were not looking when this one failed, so say it once. */
  function unsent(clientId: string) {
    const s = db.prepare("SELECT topic_id, text FROM sent WHERE client_id=? AND state='failed'").get(clientId) as { topic_id: string; text: string } | undefined;
    if (s) void ctx.push.notify({ title: `${api.get(s.topic_id)?.name ?? 'Hermes'}: your message did not go out`, body: preview(typed(s.text), 160) || 'Open to try again', privateBody: 'Open to try again', url: `/t/${encodeURIComponent(s.topic_id)}`, tag: `unsent:${clientId}` });
  }
  /** Hermes can let go of our seat in a chat without a word. Sitting down again is safe, so one such no is not the end of it. */
  async function seated<T>(lane: Lane, act: () => Promise<T>): Promise<T> {
    try { return await act(); } catch (e) { if (!(e instanceof RpcError) || e.data?.field !== 'subscription') throw e; lane.subscribed = false; await subscribe(lane); return act(); }
  }
  /** The quoted files are handed over as well, so "make this one shorter" about a PDF is enough. */
  const pointing = (re: Re) => pointer(re, (re.files ?? []).flatMap((f) => { const m = ctx.files.media(f); const at = m && ctx.files.handOver(f); return at ? [{ name: m.name.replace(/\s+/g, ' '), at }] : []; }));
  async function submit(clientId: string) {
    const s = db.prepare('SELECT * FROM sent WHERE client_id=?').get(clientId) as any;
    const lane = lanes.get(s.topic_id);
    if (!lane) throw new HttpError(404, 'That topic is not in Hermes', 'no_topic');
    const fail = (e: Error) => { db.prepare("UPDATE sent SET state='failed', error=? WHERE client_id=?").run(e.message, clientId); bus.emit({ type: 'refresh', topicId: s.topic_id }); };
    try {
      if (!lane.subscribed) await subscribe(lane);
      const attachments: { path: string; mime: string }[] = []; let text = s.text as string;
      for (const fid of JSON.parse(s.files) as string[]) {
        const m = ctx.files.media(fid); if (!m) continue;
        const pic = await ctx.files.picture(fid);
        if (pic) { const r = await seated(lane, () => gw.rpc('image.attach_bytes', { session_id: lane.sessionId, content_base64: fs.readFileSync(pic.path).toString('base64'), filename: `${path.parse(m.name).name}${EXT[pic.mime]}` }, 60_000)); ctx.files.pictured(fid, r.path); attachments.push({ path: r.path, mime: r.mime }); continue; }
        // Hermes' own file.attach says no to every chat it shares with Telegram. A file from Telegram reaches Hermes as a path in the words, so one from here does too.
        const at = ctx.files.handOver(fid); if (!at) throw new HttpError(410, `${m.name} is not on the computer any more. Add it again.`, 'file_gone');
        text = `${text}\n\n${told(m, at)}`.trim();
      }
      if (!text.trim()) text = 'Have a look at this.';
      if (s.re) text = `${pointing(JSON.parse(s.re))}\n\n${text}`;
      const r = await seated(lane, () => gw.rpc('prompt.submit', { session_id: lane.sessionId, submission_id: clientId, text, ...(attachments.length ? { attachments } : {}), ...(s.voice ? { surface: 'voice-live', voice_context: s.voice } : {}) }));
      db.prepare("UPDATE sent SET state='queued', admission_id=?, session_id=? WHERE client_id=? AND state<>'sent'").run(r.admission_id, lane.sessionId, clientId);
      const t = turnOf(lane.topicId);
      if (t.state === 'idle') { Object.assign(t, blank(), { state: 'queued', startedAt: Date.now() }); emitTurn(lane.topicId); }
    } catch (e) { fail(e as Error); if (e instanceof RpcError) console.error('[chat] send', s.topic_id, e.reason, JSON.stringify(e.data ?? null).slice(0, 300)); // Only a plain no, or never having been connected, means that Hermes does not have it.
      const sure = e instanceof RpcError || /not reachable/.test((e as Error).message); throw e instanceof HttpError ? e : new HttpError(502, e instanceof RpcError ? refusal(e) : (e as Error).message, e instanceof RpcError && e.reason === 'not_found' ? 'no_chat' : sure ? 'send_failed' : 'send_unsure'); }
  }

  const api: TopicsApi & { start(): void } = {
    list: () => cached,
    get: (id) => cached.find((t) => t.id === id) ?? null,
    bySession: (sid) => { const l = bySid.get(sid); return l ? api.get(l.topicId) : null; },
    fromDeliver(target) {
      const t = String(target).split(',')[0].trim();
      if (t === 'telegram' || t === 'dm' || (OWNER_ID !== 'none' && (t === OWNER_ID || t === `telegram:${OWNER_ID}`))) return OWNER_ID === 'none' ? null : 'dm';
      const m = t.match(/^(?:telegram:)?(-\d+)(?::(\d+))?$/);
      if (m) return m[1] === GROUP_CHAT ? `t:${m[2] ?? '1'}` : null;
      return /^\d+$/.test(t) ? `t:${t}` : null;
    },
    touch,
    async create(name) {
      // Not with the name: Hermes would open whichever chat already has it, instead of a new one.
      const r = await gw.rpc('session.create', {});
      db.prepare('INSERT INTO app_topics VALUES(?,?,?,0)').run(r.session_id, name, Date.now());
      // It exists from here on. A seat that is refused now is asked for again with the first message.
      syncLanes(); await subscribe(lanes.get(`app:${r.session_id}`)!).catch(() => {}); rebuild();
      return api.get(`app:${r.session_id}`)!;
    },
    putAway(id, away) {
      const sid = id.slice(4); if (!id.startsWith('app:') || !db.prepare('UPDATE app_topics SET archived=? WHERE session_id=?').run(away ? 1 : 0, sid).changes) return false;
      if (away) { bySid.delete(sid); lanes.delete(id); live.delete(id); } else { syncLanes(); checkRoutes(); }
      rebuild(); return true;
    },
    async send(topicId, input) {
      const lane = lanes.get(topicId);
      if (!lane) throw new HttpError(404, 'That topic is not in Hermes', 'no_topic');
      const now = Date.now(); const files = JSON.stringify(input.fileIds ?? []); const re = input.re ? JSON.stringify(input.re) : null;
      if (db.prepare('SELECT 1 FROM sent WHERE client_id=?').get(input.clientId)) {
        const prior = db.prepare('SELECT state FROM sent WHERE client_id=?').get(input.clientId) as { state: string };
        if (prior.state !== 'failed' && !(prior.state === 'sending' && !inFlight.has(input.clientId))) return { clientId: input.clientId, state: 'queued' };
        db.prepare("UPDATE sent SET state='sending', at=? WHERE client_id=?").run(now, input.clientId);
        await deliver(input.clientId);
        return { clientId: input.clientId, state: 'queued' };
      }
      if (!input.asked && (db.prepare('SELECT notes_only n FROM topic_prefs WHERE topic_id=?').get(topicId) as any)?.n) {
        db.prepare('INSERT INTO notes(id,topic_id,text,files,at,re) VALUES(?,?,?,?,?,?)').run(input.clientId, topicId, input.text, files, now, re);
        bus.emit({ type: 'refresh', topicId });
        return { clientId: input.clientId, state: 'saved' };
      }
      const later = input.sendAt && input.sendAt > now + 5000 ? input.sendAt : null;
      db.prepare('INSERT INTO sent(client_id,topic_id,text,files,via,at,state,send_at,voice,re) VALUES(?,?,?,?,?,?,?,?,?,?)').run(input.clientId, topicId, input.text, files, input.via ?? 'app', later ?? now, later ? 'scheduled' : 'sending', later, input.voiceContext ?? null, re);
      if (later) return { clientId: input.clientId, state: 'scheduled' };
      await deliver(input.clientId);
      return { clientId: input.clientId, state: 'queued' };
    },
    start() {
      rebuild();
      gw.on('up', () => { for (const l of lanes.values()) Object.assign(l, { subscribed: false, tries: 0, retryAt: 0 }); void subscribeAll().then(redeliver); answers.soon(5000); });
      gw.on('state', (link) => bus.emit({ type: 'link', link }));
      gw.on('event', onEvent); gw.on('request', refuse);
      bus.on((e) => { const id = e.type === 'card' ? e.card.topicId : e.type === 'event' ? e.event.topicId : null; if (id) touch(id); });
      setInterval(() => answers.soon(), 60_000).unref(); answers.soon();
      setInterval(() => {
        for (const c of asked()) if (c.liveUntil && c.liveUntil < Date.now() - 3000) late(c.id);
        void lookAgain();
        // Due while Hermes is away: it keeps its place and goes out once the line is back.
        if (gw.state === 'live') for (const r of db.prepare("SELECT client_id FROM sent WHERE state='scheduled' AND send_at<=?").all(Date.now()) as { client_id: string }[]) { db.prepare("UPDATE sent SET state='sending', at=? WHERE client_id=?").run(Date.now(), r.client_id); deliver(r.client_id).catch((e) => { console.error('[chat] scheduled send', e.message); unsent(r.client_id); }); }
        checkRoutes();
      }, 5000).unref();
    },
  };
  for (const col of ['sent ADD COLUMN voice', 'sent ADD COLUMN re', 'notes ADD COLUMN re']) try { db.exec(`ALTER TABLE ${col} TEXT`); } catch { /* already there */ }

  /** Acts on the running turn. Hermes checks the turn number and tells us the right one when ours is behind. */
  async function onTurn(lane: Lane, method: string, more: object, sorry: string) {
    const act = () => gw.rpc(method, { session_id: lane.sessionId, execution_generation: lane.generation, ...more });
    try { await act(); } catch (e) {
      const right = e instanceof RpcError ? e.data?.execution_generation : null;
      if (!right || right === lane.generation) throw new HttpError(502, sorry, 'turn_failed');
      lane.generation = right;
      await act().catch(() => { throw new HttpError(502, sorry, 'turn_failed'); });
    }
  }

  // ---- routes ------------------------------------------------------------
  const tid = (c: any) => decodeURIComponent(c.req.param('id'));
  const size = (c: any) => Math.min(100, Math.max(1, Number(c.req.query('limit')) || 40));
  const laneOf = (c: any) => { const l = lanes.get(tid(c)); if (!l) throw new HttpError(404, 'That topic is not in Hermes', 'no_topic'); return l; };
  const topicFor = (sid: string, key: string | null) => { const id = topicOfKey(key) ?? `app:${sid}`; return lanes.has(id) ? id : null; };
  app.get('/api/topics', (c) => c.json(c.req.query('archived') === '1' ? describe((db.prepare('SELECT session_id s FROM app_topics WHERE archived=1').all() as { s: string }[]).map((r) => ({ topicId: `app:${r.s}`, sessionId: r.s, model: null }))) : cached));
  app.post('/api/topics', async (c) => {
    const b = await body(c); const name = String(b.name ?? '').trim().slice(0, 60) || 'New chat';
    return c.json(await api.create(name));
  });
  app.patch('/api/topics/:id', async (c) => {
    const id = tid(c); const b = await body(c);
    db.prepare('INSERT OR IGNORE INTO topic_prefs(topic_id) VALUES(?)').run(id);
    for (const [k, col] of [['pinned', 'pinned'], ['muted', 'muted'], ['notesOnly', 'notes_only']] as const) if (typeof b[k] === 'boolean') db.prepare(`UPDATE topic_prefs SET ${col}=? WHERE topic_id=?`).run(b[k] ? 1 : 0, id);
    for (const k of ['name', 'color'] as const) if (typeof b[k] === 'string') db.prepare(`UPDATE topic_prefs SET ${k}=? WHERE topic_id=?`).run(b[k].slice(0, 60) || null, id);
    if (typeof b.archived === 'boolean') api.putAway(id, b.archived);
    rebuild(); return c.json(api.get(id));
  });
  app.post('/api/topics/:id/read', (c) => { db.prepare('INSERT INTO topic_prefs(topic_id,read_at) VALUES(?,?) ON CONFLICT(topic_id) DO UPDATE SET read_at=excluded.read_at').run(tid(c), Date.now()); touch(tid(c)); return c.json({ ok: true }); });
  app.get('/api/topics/:id/timeline', (c) => c.json(timeline(tid(c), Number(c.req.query('before')) || Date.now() + 60_000, size(c), c.req.query('session') || undefined)));
  app.get('/api/topics/:id/sessions', (c) => {
    const lane = laneOf(c);
    return c.json(theirs(lane).map((sid) => sessionInfo(sid)).filter((s) => !!s).map((s) => ({ id: s.id, title: s.title, startedAt: s.startedAt, lastAt: s.lastAt, count: s.count, current: s.id === lane.sessionId }) satisfies TopicSession));
  });
  /** Reading only, for a chat older than the topics or one put away. Bots, jobs and other apps keep theirs to themselves. */
  app.get('/api/sessions/:sid/timeline', (c) => {
    const sid = c.req.param('sid'); const s = sessionInfo(sid);
    if (!s || (s.source !== 'telegram' && !db.prepare('SELECT 1 FROM app_topics WHERE session_id=?').get(sid))) throw new HttpError(404, 'That chat is not here', 'no_session');
    const limit = size(c); const rows = page([sid], Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER, limit); const id = topicFor(sid, s.key);
    return c.json({ items: [...rows].reverse().map((r) => ({ type: 'message', at: r.at, message: toMessage(r, id) })), before: rows.length >= limit ? rows[rows.length - 1].at : null } satisfies TimelinePage);
  });
  app.get('/api/topics/:id/turn', (c) => c.json(toTurn(tid(c))));
  app.post('/api/topics/:id/send', async (c) => {
    const b = await body(c); const text = String(b.text ?? '').slice(0, 60_000);
    if (!text.trim() && !b.fileIds?.length) throw new HttpError(400, 'Nothing to send', 'empty');
    if (!/^[\w-]{8,64}$/.test(String(b.clientId))) throw new HttpError(400, 'Missing message id', 'bad_id');
    return c.json(await api.send(tid(c), { text, clientId: b.clientId, fileIds: (b.fileIds ?? []).map(String).slice(0, 10), via: b.via === 'voice' ? 'voice' : 'app', sendAt: Number(b.sendAt) || null, re: toRe(b.re) }));
  });
  app.delete('/api/scheduled/:id', (c) => { const r = db.prepare("DELETE FROM sent WHERE client_id=? AND state IN ('scheduled','failed')").run(c.req.param('id')); return c.json({ ok: r.changes > 0 }); });
  app.get('/api/topics/:id/scheduled', (c) => c.json(db.prepare("SELECT client_id id, text, send_at sendAt FROM sent WHERE topic_id=? AND state='scheduled' ORDER BY send_at").all(tid(c))));
  app.post('/api/topics/:id/stop', async (c) => {
    const lane = laneOf(c);
    const t = turnOf(lane.topicId); t.stopped = true;
    ctx.audit(c.var.device.id, 'stop', lane.topicId);
    await onTurn(lane, 'session.interrupt', {}, 'Hermes did not confirm the stop').catch((e) => { t.stopped = false; throw e; });
    return c.json({ ok: true });
  });
  app.post('/api/topics/:id/steer', async (c) => {
    const lane = laneOf(c);
    const b = await body(c); const text = String(b.text ?? '').trim().slice(0, 20_000); if (!text) throw new HttpError(400, 'Nothing to send', 'empty');
    const re = toRe(b.re); await onTurn(lane, 'session.steer', { text: re ? `${pointing(re)}\n\n${text}` : text }, 'Hermes could not take that in now. Send it as a normal message.'); return c.json({ ok: true });
  });
  /** The same as /new in Telegram, which is also where Hermes says it has started over. */
  const starting = new Set<string>();
  app.post('/api/topics/:id/fresh', async (c) => {
    const lane = laneOf(c); const id = lane.topicId; const old = lane.sessionId;
    if (!lane.sessionKey) throw new HttpError(400, 'This chat only lives in the app. Start a new chat instead.', 'app_only');
    if (starting.has(id)) throw new HttpError(409, 'Already starting fresh', 'busy');
    starting.add(id);
    try {
      ctx.audit(c.var.device.id, 'fresh', id);
      if (!lane.subscribed) await subscribe(lane);
      // Sent behind a running turn, /new would wait for it. Telegram's own stops the turn first.
      if ((await resume(lane))?.running) { const t = turnOf(id); t.stopped = true; await onTurn(lane, 'session.interrupt', {}, 'Hermes could not be stopped, so nothing was changed. Try again in a moment.').catch((e) => { t.stopped = false; throw e; }); }
      await gw.rpc('prompt.submit', { session_id: old, submission_id: crypto.randomUUID(), text: '/new' }).catch((e) => { throw new HttpError(502, (e as Error).message, 'fresh_failed'); });
      const end = Date.now() + 25_000;
      while (routes().find((r) => r.sessionKey === lane.sessionKey)?.sessionId === old) {
        if (Date.now() > end) throw new HttpError(504, 'Hermes has not started fresh yet. Look in Telegram: it may be asking you to confirm.', 'fresh_slow');
        await new Promise((ok) => setTimeout(ok, 250));
      }
      syncLanes(); await subscribeAll(); refreshSoon(id, 0);
      return c.json({ ok: true, note: 'Hermes starts fresh here and in Telegram. The older chat is kept.' });
    } finally { starting.delete(id); }
  });
  app.get('/api/search', (c) => {
    const apps = new Map((db.prepare('SELECT session_id s, name FROM app_topics').all() as { s: string; name: string }[]).map((r) => [r.s, r.name]));
    return c.json(search(c.req.query('q') ?? '', [...apps.keys()]).map((r) => { const topicId = topicFor(r.sessionId, r.sessionKey); return { sessionId: r.sessionId, topicId, topicName: (topicId && api.get(topicId)?.name) || apps.get(r.sessionId) || null, messageId: `m:${r.id}`, at: r.at, role: r.role === 'user' ? 'you' : 'assistant', snippet: r.snippet } satisfies SearchHit; }));
  });
  app.get('/api/slash', async (c) => c.json(await gw.rpc('commands.catalog', {})));
  return api;
}
