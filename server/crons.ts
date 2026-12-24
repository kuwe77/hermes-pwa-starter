import type { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Card, Cron, CronRun, MediaItem } from '../shared/types.ts';
import { redact } from './bots.ts';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { ASSISTANT, HERMES_HOME, PRIVATE_BOTS } from './config.ts';
import { safetyOf } from './cron-safety.ts';
import type { Ctx, Env } from './ctx.ts';
import { openHermesDb } from './db.ts';
import { cleanAssistant, preview } from './hermes/clean.ts';
import { control } from './hermes/control.ts';
import type { GwEvent } from './hermes/link.ts';

/** The doors into Hermes. Tests swap them; nothing else in this file reaches outside the app. */
export interface CronDeps {
  home: string;
  rpc(bot: string, params: Record<string, unknown>): Promise<any>;
  /** Hermes' own Run now. Resolves to its `{status, body}` answer once the claim is decided. */
  runNow(jobId: string, profileHome: string): Promise<{ status: number; body: any }>;
}
interface Job {
  id: string; name: string; bot: string; schedule?: any; schedule_display?: string; deliver?: string | null; enabled?: boolean; state?: string;
  next_run_at?: string | null; last_run_at?: string | null; last_status?: string | null; last_error?: string | null; script?: string | null; prompt?: string | null;
  origin?: { platform?: string; chat_id?: string | number; thread_id?: string | number | null } | null;
}
/** `preview`: it has never run, so the card shows its orders, not a result. */
interface Replay { ok: boolean; preview: boolean; note: string; cardIds: string[]; topicId: string | null }
export interface CronTest { cronId: string; name: string; ok: boolean; preview: boolean; note: string; topicId: string | null }
interface RunRow { id: string; cron_id: string; bot: string; name: string; started_at: number; ms: number | null; status: CronRun['status']; silent: number; preview: string; output: string | null; file: string | null }

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ms = (iso: unknown) => { const n = typeof iso === 'string' ? Date.parse(iso) : NaN; return Number.isFinite(n) ? n : null; };

/** For Hermes' small stores. Even a read-only handle leaves -shm and -wal files beside a WAL database, so this reads the file as it stands
 *  unless there really is something waiting in the log. Open it for one read and close it: an immutable handle never sees later writes. */
export function peekHermesDb(file: string): DatabaseSync | null {
  if (!fs.existsSync(file)) return null;
  if ((fs.statSync(`${file}-wal`, { throwIfNoEntry: false })?.size ?? 0) > 0) return openHermesDb(file);
  return new DatabaseSync(`file:${encodeURI(file)}?immutable=1`, { readOnly: true });
}

// ---- reading what Hermes stored ------------------------------------------
const SILENT = /^`{0,3}(?:\[SILENT\]|SILENT|NO[_ ]REPLY|\[NO[_ ]REPLY\])`{0,3}[.!]?$/i;
export function isSilent(text: string): boolean {
  const t = text.trim();
  if (!t || /^\[SILENT\]/i.test(t)) return true;
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  return SILENT.test(lines[0]) || SILENT.test(lines[lines.length - 1]);
}

/** What a stored run said. Agent runs carry the whole prompt first, and a prompt can quote the same heading. */
export function parseOutput(raw: string): { text: string; silent: boolean; failed: boolean } {
  const doc = raw.replace(/\r\n?/g, '\n');
  if (!doc.trim()) return { text: 'It stopped before it wrote a result', silent: false, failed: true };
  const done = (text: string) => {
    const failed = /^\[CRON_FAILURE\]/.test(text.trim());
    const t = text.replace(/^\s*\[CRON_FAILURE\]\s*/, '').trim();
    return { text: !failed && isSilent(t) ? '' : t, silent: !failed && isSilent(t), failed };
  };
  if (/^## Prompt$/m.test(doc) && !/^\*\*Mode:\*\*/m.test(doc.slice(0, doc.indexOf('\n## Prompt')))) {
    const err = doc.lastIndexOf('\n## Error');
    if (/^# Cron Job:.*\(FAILED\)$/m.test(doc.slice(0, doc.indexOf('\n\n')))) return { text: err >= 0 ? doc.slice(err + 9).replace(/^```\w*$/gm, '').trim() : '', silent: false, failed: true };
    // The length Hermes stamps tells the real heading from one quoted inside the answer itself.
    for (const m of doc.matchAll(/^\*\*Response Characters:\*\* (\d+)\n## Response\n\n/gm)) {
      const tail = doc.slice(m.index + m[0].length);
      if ([...tail].length === Number(m[1]) + 1) return done(tail);
    }
    const i = doc.lastIndexOf('\n## Response');
    if (i >= 0) return done(doc.slice(i + '\n## Response'.length));
    return { text: err >= 0 ? doc.slice(err + 9).trim() : '', silent: false, failed: true };
  }
  const cut = doc.indexOf('\n---\n');
  const head = cut >= 0 ? doc.slice(0, cut) : doc;
  const status = head.match(/^\*\*Status:\*\* (.+)$/m)?.[1] ?? '';
  if (/^(?:silent|no_change)/.test(status) || (cut < 0 && /^Script gate returned `wakeAgent=false`/m.test(doc))) return { text: '', silent: true, failed: false };
  if (status) return { text: doc.slice(doc.indexOf(status) + status.length).trim(), silent: false, failed: true };
  if (cut >= 0) return done(doc.slice(cut + 5));
  return { text: doc.replace(/^# Cron Job:.*\n+/, '').trim(), silent: false, failed: /^(?:# Cron Job:.*\(FAILED\)|Error:)/m.test(doc) };
}

/** Script output opens with status icons; the run's own status already says that. */
const noIcon = (s: string) => s.replace(/^(?:\p{Extended_Pictographic}|\uFE0F|\u200D|\s)+/u, '');
export function errorLine(error: string | null | undefined): string {
  const e = String(error ?? '').trim();
  if (/^interrupted$/i.test(e)) return 'Hermes restarted before it finished';
  const lines = e.split('\n').map((l) => noIcon(preview(l))).filter((l) => l && !/^(?:stdout|stderr):$/i.test(l));
  // Python puts the reason last.
  if (/^Traceback /.test(lines[0] ?? '')) return lines[lines.length - 1];
  return lines.find((l) => !/^Script exited with code \d+$/i.test(l)) ?? lines[0] ?? 'It stopped with an error';
}

const clock = (h: number, m: number) => `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
export function scheduleText(s: any, fallback = ''): string {
  if (s?.kind === 'interval' && s.minutes) {
    const [n, unit] = s.minutes % 1440 === 0 ? [s.minutes / 1440, 'day'] : s.minutes % 60 === 0 ? [s.minutes / 60, 'hour'] : [s.minutes, 'minute'];
    return n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  }
  const at = s?.kind === 'once' ? ms(s.run_at) : null;
  if (at) { const d = new Date(at); return `Once, ${d.getDate()} ${d.toLocaleString('en-GB', { month: 'short' })} ${String(d.getFullYear()).slice(2)}, ${clock(d.getHours(), d.getMinutes())}`; }
  const expr = String(s?.expr ?? (typeof s === 'string' ? s : fallback));
  const [mi, hr, dom, mon, dow] = expr.trim().split(/\s+/);
  if (dom !== '*' || mon !== '*' || dow === undefined) return expr;
  const days = dow === '*' ? '' : dow === '1-5' ? ' on weekdays' : null;
  if (days === null) return expr;
  const range = hr.match(/^(\d+)-(\d+)$/);
  const between = range ? `, ${clock(+range[1], 0)} to ${clock((+range[2] + 1) % 24, 0)}` : '';
  if (/^\*\/\d+$/.test(mi) && (hr === '*' || range)) return `Every ${mi.slice(2)} minutes${between}${days}`;
  if (/^\d+$/.test(mi) && hr === '*') return `Every hour at :${mi.padStart(2, '0')}${days}`;
  if (/^\d+$/.test(mi) && /^\d+(,\d+)*$/.test(hr)) return `${days ? '' : 'Daily, '}${hr.split(',').map((h) => clock(+h, +mi)).join(', ')}${days}`;
  return expr;
}

/** File names carry the Mac's own clock, to the second. */
function stamp(name: string): number | null {
  const m = name.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\.md$/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null;
}

/** Test cards must not lead anywhere: replayed text can hold links that act as soon as they are opened. */
export const unlink = (md: string) => md.replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, '$1').replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, '$1').replace(/<?\b[a-z][a-z0-9+.-]*:\/\/[^\s)>\]]+>?/gi, '(link removed)').replace(/\b(?:www\.|wa\.me\/)[^\s)>\]]+/gi, '(link removed)');

export function createCrons(ctx: Ctx, deps: CronDeps) {
  const { db } = ctx;
  db.exec(`
    CREATE TABLE IF NOT EXISTS cron_runs(id TEXT PRIMARY KEY, cron_id TEXT NOT NULL, bot TEXT NOT NULL, name TEXT NOT NULL, started_at INTEGER NOT NULL, ms INTEGER, status TEXT NOT NULL, silent INTEGER NOT NULL DEFAULT 0, preview TEXT NOT NULL DEFAULT '', output TEXT, file TEXT);
    CREATE INDEX IF NOT EXISTS cron_runs_job ON cron_runs(cron_id, started_at);
    CREATE INDEX IF NOT EXISTS cron_runs_at ON cron_runs(started_at);
    CREATE INDEX IF NOT EXISTS cron_runs_file ON cron_runs(file);
    CREATE TABLE IF NOT EXISTS cron_alerts(cron_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, at INTEGER NOT NULL);
  `);
  const q = {
    get: db.prepare('SELECT * FROM cron_runs WHERE id=?'),
    put: db.prepare('INSERT INTO cron_runs(id,cron_id,bot,name,started_at,ms,status,silent,preview,output,file) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET ms=excluded.ms,status=excluded.status,silent=excluded.silent,preview=excluded.preview,output=excluded.output,file=excluded.file'),
    byFile: db.prepare('SELECT id FROM cron_runs WHERE file=?'),
    running: db.prepare("SELECT 1 FROM cron_runs WHERE cron_id=? AND status='running'"),
    alert: db.prepare('SELECT 1 FROM cron_alerts WHERE cron_id=?'),
  };

  const homeOf = (bot: string) => (bot === 'default' ? deps.home : path.join(deps.home, 'profiles', bot));
  function bots(): string[] {
    let profiles: string[] = [];
    try { profiles = fs.readdirSync(path.join(deps.home, 'profiles')); } catch {}
    return ['default', ...profiles.filter((p) => fs.existsSync(path.join(homeOf(p), 'cron/jobs.json')))];
  }
  const lastGood = new Map<string, Job[]>();
  function jobsOf(bot: string): Job[] {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(homeOf(bot), 'cron/jobs.json'), 'utf8'));
      lastGood.set(bot, (j.jobs ?? []).map((x: any) => ({ ...x, bot })));
    } catch (e) { if (!lastGood.has(bot)) console.error('[crons] job list', bot, (e as Error).message); }
    return lastGood.get(bot) ?? [];
  }
  const allJobs = () => bots().flatMap(jobsOf);
  /** Someone else's jobs are on the list, but what they said is never read or kept, and nothing of theirs is switched. */
  const open = (bot: string) => !PRIVATE_BOTS.has(bot);
  const hands = (j: Job) => { if (!open(j.bot)) throw new HttpError(403, 'This job belongs to someone else, so it is only listed here.', 'private'); };
  function need(id: string): Job { const j = allJobs().find((x) => x.id === id); if (!j) throw new HttpError(404, 'That job is not in Hermes any more', 'no_cron'); return j; }

  function topicOf(j: Job): string | null {
    const s = safetyOf(j);
    const target = j.deliver === 'origin' && j.origin?.chat_id != null ? `telegram:${j.origin.chat_id}${j.origin.thread_id ? `:${j.origin.thread_id}` : ''}` : j.deliver;
    return s.topic ?? (target && target !== 'local' ? ctx.topics.fromDeliver(target) : null);
  }
  function deliverTo(j: Job): Cron['deliverTo'] {
    const d = String(j.deliver ?? '');
    return (d && d !== 'local') || safetyOf(j).direct ? 'chat' : 'none';
  }
  function toCron(j: Job): Cron {
    const s = safetyOf(j);
    const error = j.last_status && j.last_status !== 'ok';
    return {
      id: j.id, bot: j.bot, name: j.name, schedule: scheduleText(j.schedule, j.schedule_display), topicId: topicOf(j), deliver: j.deliver ?? 'local', enabled: j.enabled !== false,
      nextAt: j.enabled === false ? null : ms(j.next_run_at), lastAt: ms(j.last_run_at),
      lastStatus: q.running.get(j.id) ? 'running' : !j.last_status ? null : error ? 'error' : 'ok', lastError: error && open(j.bot) ? errorLine(j.last_error) : null,
      effect: s.effect, risk: s.risk, script: j.script ?? null, deliverTo: deliverTo(j),
    };
  }
  /** The gateway answers for what is live now; jobs.json carries the rest, and stands in when the gateway is away. */
  async function list(): Promise<Cron[]> {
    const jobs = allJobs();
    try {
      const r = await deps.rpc('default', { action: 'list', include_disabled: true });
      for (const row of r?.jobs ?? []) {
        const { job_id: id, schedule, ...live } = row;
        const j = jobs.find((x) => x.bot === 'default' && x.id === id);
        if (j) for (const k of ['name', 'enabled', 'state', 'deliver', 'next_run_at', 'last_run_at', 'last_status', 'last_error'] as const) { if (live[k] !== undefined) (j as any)[k] = live[k]; }
        else if (id) jobs.push({ ...live, id, bot: 'default', schedule_display: schedule });
      }
    } catch {}
    return jobs.map(toCron).sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity) || a.name.localeCompare(b.name));
  }

  // ---- run history -------------------------------------------------------
  const toRun = (r: RunRow): CronRun => ({ id: r.id, cronId: r.cron_id, cronName: r.name, startedAt: r.started_at, ms: r.ms, status: r.status, silent: !!r.silent, preview: r.preview });
  const quietLine = (j: Job) => (safetyOf(j).direct ? 'Ran. Any cards it made were sent on their own.' : 'Ran, nothing to report');
  function save(j: Job, r: { id: string; at: number; ms: number | null; status: CronRun['status']; file: string | null; error?: string | null; suppressed?: boolean }): RunRow {
    let out: ReturnType<typeof parseOutput> | null = null;
    if (r.file) try { out = parseOutput(fs.readFileSync(r.file, 'utf8')); } catch {}
    const status = r.status === 'ok' && out?.failed ? 'error' : r.status;
    const silent = status === 'ok' && (out ? out.silent : !!r.suppressed);
    const text = status === 'error' ? out?.text || r.error || '' : out?.text ?? '';
    const line = status === 'running' ? 'Running now' : status === 'missed' ? 'Missed its time' : status === 'error' ? errorLine(r.error || out?.text) : silent ? quietLine(j) : noIcon(preview(cleanAssistant(text).text, 180)) || 'Finished';
    q.put.run(r.id, j.id, j.bot, j.name, r.at, r.ms, status, silent ? 1 : 0, line, text ? text.slice(0, 200_000) : null, r.file);
    return q.get.get(r.id) as unknown as RunRow;
  }
  const outDir = (j: Job) => path.join(homeOf(j.bot), 'cron/output', j.id);
  function filesOf(j: Job): { file: string; at: number }[] {
    try { return fs.readdirSync(outDir(j)).flatMap((n) => { const at = stamp(n); return at ? [{ file: path.join(outDir(j), n), at }] : []; }); } catch { return []; }
  }

  /** Hermes keeps 1,000 ledger rows and 50 outputs per job, about a day for the busy ones, so runs are copied here. */
  function sync(): CronRun[] {
    const finished: RunRow[] = [];
    for (const bot of bots().filter(open)) {
      const jobs = new Map(jobsOf(bot).map((j) => [j.id, j]));
      let rows: any[] = [];
      let x: DatabaseSync | null = null;
      try { x = peekHermesDb(path.join(homeOf(bot), 'cron/executions.db')); rows = !x ? [] : x.prepare('SELECT id,job_id,status,claimed_at,started_at,finished_at,error,delivery_outcome FROM executions ORDER BY claimed_at DESC LIMIT 1000').all(); } catch (e) { console.error('[crons] ledger', bot, (e as Error).message); } finally { try { x?.close(); } catch {} }
      const listed = new Map<string, ReturnType<typeof filesOf>>();
      for (const e of rows.reverse()) {
        const old = q.get.get(e.id) as unknown as RunRow | undefined;
        const j = jobs.get(e.job_id);
        const live = e.status === 'claimed' || e.status === 'running';
        const at = ms(e.started_at) ?? ms(e.claimed_at);
        if (!j || !at || (old && (live || old.status !== 'running'))) continue;
        const status = live ? 'running' : e.status === 'completed' ? 'ok' : e.status === 'missed' || e.status === 'cancelled' ? 'missed' : 'error';
        const end = ms(e.finished_at);
        let file: string | null = null;
        if (!live && status !== 'missed' && end) {
          if (!listed.has(j.id)) listed.set(j.id, filesOf(j));
          file = listed.get(j.id)!.filter((f) => f.at >= at - 1000 && f.at <= end + 2000).sort((a, b) => b.at - a.at)[0]?.file ?? null;
          if (file) db.prepare('DELETE FROM cron_runs WHERE file=? AND id<>?').run(file, e.id);
        }
        const row = save(j, { id: e.id, at, ms: end && status !== 'missed' ? Math.max(0, end - at) : null, status, file, error: e.error, suppressed: e.delivery_outcome === 'suppressed' });
        if (!live) finished.push(row);
      }
      if (rows.length) {
        const known = new Set(rows.map((r) => r.id));
        for (const r of db.prepare("SELECT * FROM cron_runs WHERE bot=? AND status='running' AND started_at<?").all(bot, Date.now() - 6 * HOUR) as unknown as RunRow[]) if (!known.has(r.id)) db.prepare("UPDATE cron_runs SET status='error', preview='It never reported back' WHERE id=?").run(r.id);
      }
    }
    return settle(finished);
  }
  /** Outputs whose ledger row was already gone, e.g. everything older than a day on the first start. */
  function backfill() {
    for (const j of allJobs().filter((j) => open(j.bot))) for (const f of filesOf(j)) {
      // A run that is still sending has its file already but no finished row yet.
      if (f.at > Date.now() - 10 * MIN || q.byFile.get(f.file)) continue;
      save(j, { id: `${j.id}-${path.basename(f.file, '.md')}`, at: f.at, ms: null, status: 'ok', file: f.file });
    }
    db.prepare("DELETE FROM cron_runs WHERE (silent=1 AND started_at<?) OR started_at<?").run(Date.now() - 14 * DAY, Date.now() - 120 * DAY);
  }

  const started = () => !!db.prepare("SELECT 1 FROM kv WHERE key='crons.started'").get();
  function settle(finished: RunRow[]): CronRun[] {
    const first = !started();
    if (first) db.prepare("INSERT INTO kv(key,value) VALUES('crons.started',?)").run(String(Date.now()));
    const latest = new Map<string, RunRow>();
    for (const r of finished) if (r.status !== 'missed') latest.set(r.cron_id, r);
    for (const r of latest.values()) {
      if (r.status === 'ok') { db.prepare('DELETE FROM cron_alerts WHERE cron_id=?').run(r.cron_id); continue; }
      if (q.alert.get(r.cron_id) || (!first && !ctx.settings.get().notifyCrons)) continue;
      db.prepare('INSERT INTO cron_alerts(cron_id,run_id,at) VALUES(?,?,?)').run(r.cron_id, r.id, Date.now());
      // What was already failing when the app was first installed is on the list, not news.
      if (!first) void ctx.push.notify({ title: 'A scheduled job failed', body: `${r.name}: ${r.preview}`, privateBody: 'A scheduled job failed', url: `/crons/${r.cron_id}`, tag: `cron:${r.cron_id}` }).catch((e) => console.error('[crons] alert', e.message));
    }
    if (first) return [];
    const runs = finished.map(toRun);
    for (const run of runs) ctx.bus.emit({ type: 'cron', run });
    return runs;
  }

  function runs(id: string, limit = 50): CronRun[] { return (db.prepare('SELECT * FROM cron_runs WHERE cron_id=? ORDER BY started_at DESC LIMIT ?').all(id, Math.min(200, Math.max(1, limit))) as unknown as RunRow[]).map(toRun); }
  function recent(since: number): CronRun[] { return (db.prepare('SELECT * FROM cron_runs WHERE started_at>=? ORDER BY started_at DESC LIMIT 3000').all(since) as unknown as RunRow[]).map(toRun); }
  function detail(cronId: string, runId: string): { run: CronRun; output: string; files: MediaItem[] } {
    const r = q.get.get(runId) as unknown as RunRow | undefined;
    if (!r || r.cron_id !== cronId) throw new HttpError(404, 'That run is not stored any more', 'no_run');
    const c = cleanAssistant(r.output ?? '');
    const j = allJobs().find((x) => x.id === cronId);
    const files = c.paths.map((p): MediaItem => {
      const abs = p.startsWith('~/') ? path.join(process.env.HOME ?? '', p.slice(2)) : p;
      const id = ctx.files.capture(abs, { topicId: j ? topicOf(j) : null, cronId, origin: 'cron', at: r.started_at });
      return (id && ctx.files.media(id)) || { fileId: '', kind: 'document', name: path.basename(p), mime: 'application/octet-stream', size: null, missing: true };
    });
    return { run: toRun(r), output: c.text, files };
  }

  // ---- control -----------------------------------------------------------
  const paused = (j: Job) => j.state === 'paused' || (j.enabled === false && j.state !== 'completed');
  async function run(id: string, confirm: unknown): Promise<{ ok: true; note: string }> {
    const j = need(id); const s = safetyOf(j);
    if (s.risk === 'blocked') throw new HttpError(409, `${s.effect} That is why it cannot be started here; you can still run it from Hermes.`, 'blocked');
    if (j.state === 'completed') throw new HttpError(409, 'This job has finished for good, so it cannot run again.', 'finished');
    if (paused(j)) throw new HttpError(409, 'This job is paused, and running it would switch it back on. Resume it first if you want that.', 'paused');
    if (confirm !== true) throw new HttpError(400, `Confirm first. ${s.effect}`, 'confirm');
    sync();
    if (q.running.get(id)) throw new HttpError(409, 'It is already running', 'busy');
    let r: { status: number; body: any };
    try { r = await deps.runNow(id, homeOf(j.bot)); } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ECONNREFUSED') throw new HttpError(503, 'Hermes is not reachable right now, so nothing was started.', 'offline');
      throw new HttpError(504, 'Hermes did not confirm the run. Check the run list before trying again.', 'unknown');
    }
    if (r?.body?.claimed === true) return { ok: true, note: deliverTo(j) === 'none' ? 'Started. This job sends no message, so look for the result here.' : 'Started. Anything it has to say goes where it usually does.' };
    if (r?.body?.claimed === false) throw new HttpError(409, 'Hermes did not start it because it is already being run.', 'busy');
    throw new HttpError(502, 'Hermes refused to start it.', 'refused');
  }
  async function toggle(id: string, action: 'pause' | 'resume', confirm: unknown): Promise<Cron> {
    const j = need(id); hands(j);
    if (j.state === 'completed') throw new HttpError(409, 'This job has finished for good, so there is nothing to switch.', 'finished');
    const due = ms(j.next_run_at);
    // Hermes makes up a run it missed while paused, within a minute. Only a job marked safe is let through without asking.
    if (action === 'resume' && paused(j) && safetyOf(j).risk !== 'safe' && due && due < Date.now() && confirm !== true) throw new HttpError(409, `It missed a run while paused, so Hermes may run it straight away. ${safetyOf(j).effect} Turn it on anyway?`, 'confirm');
    let r: any;
    try { r = await deps.rpc(j.bot, { action, name: id }); } catch (e) { throw new HttpError(502, `Hermes did not confirm that. ${(e as Error).message}`, 'unknown'); }
    if (r?.success === false || r?.error) throw new HttpError(409, String(r.error || 'Hermes refused that').slice(0, 300), 'refused');
    return toCron(need(id));
  }

  /** Shows what a job last said, inside the app only. It reads the app's own store and writes cards; it has no way to start anything. */
  function replay(id: string): Replay {
    // A job that stays on the Mac has no topic, and a card without one is on no screen.
    const j = need(id); hands(j); const s = safetyOf(j); const now = Date.now(); const topicId = [topicOf(j), 'dm'].find((t) => t && ctx.topics.get(t)) ?? ctx.topics.list()[0]?.id ?? null;
    const row = db.prepare("SELECT * FROM cron_runs WHERE cron_id=? AND status IN ('ok','error') ORDER BY (output IS NOT NULL AND status='ok') DESC, (output IS NOT NULL) DESC, started_at DESC LIMIT 1").get(id) as unknown as RunRow | undefined;
    const cardIds: string[] = [];
    const add = (c: Partial<Card> & Pick<Card, 'id' | 'source' | 'title' | 'body' | 'actions' | 'state' | 'needsYou'>) => {
      ctx.cards.upsert({ media: [], result: null, liveUntil: null, snoozedUntil: null, createdAt: now, updatedAt: now, topicId, ...c, test: true });
      cardIds.push(c.id);
    };
    if (!topicId) return { ok: true, preview: !row, note: row ? 'There is no chat to show it in yet. Its last result is under Past runs. The job did not run.' : `No saved run yet, and no chat to show this in. ${s.effect} The job did not run.`, cardIds, topicId };
    const uid = `${id}:${now.toString(36)}`;
    let note = '';
    if (row) {
      const d = detail(id, row.id);
      const when = new Date(row.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
      add({ id: `test:cron:${uid}`, source: 'cron', title: `Test: ${j.name}`, body: unlink(d.output).slice(0, 20_000) || row.preview, media: d.files, actions: [], state: 'info', needsYou: false });
      note = d.output ? `Replayed its message from ${when} in this app only. The job did not run.` : `Its stored runs were all silent, so this shows the one from ${when}. The job did not run.`;
    }
    if (!row) {
      const due = j.enabled === false ? null : ms(j.next_run_at); const orders = unlink(redact((j.prompt ?? '').trim())).slice(0, 6000);
      const says = orders ? `${j.script ? 'It runs its own script first. Then ' : ''}${j.bot === 'default' ? ASSISTANT : j.bot} is told:\n\n${orders.split('\n').map((l) => `> ${l}`).join('\n')}` : 'It runs its own script. There are no written orders to show.';
      add({ id: `test:cron:${uid}`, source: 'cron', title: `Test: ${j.name}`, body: `${due ? `Not run yet. It is due ${new Date(due).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })}.` : 'No saved run, and it is paused.'} ${s.effect}\n\n${says}`, actions: [], state: 'info', needsYou: false });
      note = 'No saved run yet, so this shows what it will do. The job did not run.';
    }
    return { ok: cardIds.length > 0, preview: !row, note, cardIds, topicId: cardIds.length ? topicId : null };
  }

  const test = (id: string) => replay(id);
  /** Every active job, replayed. The cards ask for nothing, so this cannot set off a pile of alerts. */
  function testAll(): CronTest[] {
    return allJobs().filter((j) => j.enabled !== false && open(j.bot)).map((j) => {
      const row = { cronId: j.id, name: j.name };
      try { const { ok, preview, note, topicId } = replay(j.id); return { ...row, ok, preview, note, topicId }; } catch (e) { return { ...row, ok: false, preview: false, note: (e as Error).message, topicId: null }; }
    });
  }

  return { list, sync, backfill, runs, recent, detail, run, toggle, replay, test, testAll };
}

/** The main link belongs to the default profile, and Hermes refuses other profiles on it, so they get a short-lived socket of their own. */
async function profileRpc(home: string, params: Record<string, unknown>): Promise<any> {
  const id = await control('identify');
  const t = await control('session-ticket', { profile_id: home, instance_id: id.instance_id, purpose: 'interactive' });
  const ws = new WebSocket(`${String(id.api_origin).replace(/^http/, 'ws')}/api/ws`, ['hermes-gateway-v1', `hermes-gateway-ticket.${t.ticket}`]);
  try {
    return await new Promise((ok, no) => {
      setTimeout(() => no(new Error('Hermes took too long to answer')), 15_000).unref();
      ws.onopen = () => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'cron.manage', params }));
      ws.onclose = () => no(new Error('Hermes disconnected'));
      ws.onmessage = (m) => { const f = JSON.parse(String(m.data)); if (f.id === 1 && !f.method) f.error ? no(new Error(f.error.message || 'Hermes refused')) : ok(f.result); };
    });
  } finally { ws.close(); }
}

export function register(app: Hono<Env>, ctx: Ctx, deps?: CronDeps) {
  const real: CronDeps = {
    home: HERMES_HOME,
    rpc: (bot, params) => (bot === 'default' ? ctx.gw.rpc('cron.manage', params, params.action === 'list' ? 5000 : 20_000) : profileRpc(path.join(HERMES_HOME, 'profiles', bot), params)),
    runNow: (job_id, home) => control('cron-run-now', { job_id, home, force: false }, 15_000),
  };
  const crons = createCrons(ctx, deps ?? real);
  const pid = (c: any) => String(c.req.param('id'));

  app.get('/api/crons', async (c) => c.json(await crons.list()));
  app.get('/api/crons/runs', (c) => c.json(crons.recent(Number(c.req.query('since')) || Date.now() - DAY)));
  app.get('/api/crons/:id/runs', (c) => c.json(crons.runs(pid(c), Number(c.req.query('limit')) || 50)));
  app.get('/api/crons/:id/runs/:runId', (c) => c.json(crons.detail(pid(c), c.req.param('runId'))));
  app.post('/api/crons/:id/run', async (c) => {
    const b = await body(c);
    ctx.audit(c.var.device?.id ?? null, 'cron.run', pid(c));
    const r = await crons.run(pid(c), b.confirm);
    soon();
    return c.json(r);
  });
  for (const action of ['pause', 'resume'] as const) app.post(`/api/crons/:id/${action}`, async (c) => {
    const b = await body(c);
    ctx.audit(c.var.device?.id ?? null, `cron.${action}`, pid(c));
    return c.json(await crons.toggle(pid(c), action, b.confirm));
  });
  app.post('/api/crons/test-all', async (c) => { ctx.audit(c.var.device?.id ?? null, 'cron.test-all', ''); return c.json(crons.testAll()); });
  app.post('/api/crons/:id/test', async (c) => c.json(crons.test(pid(c))));

  let timer: NodeJS.Timeout | null = null;
  const tick = () => { timer = null; try { crons.sync(); } catch (e) { console.error('[crons] sync', (e as Error).message); } };
  const soon = () => { timer ??= setTimeout(tick, 1500).unref(); };
  ctx.gw.on('event', (e: GwEvent) => { if (e.type === 'cron.changed') soon(); });
  const fill = () => { try { crons.backfill(); } catch (e) { console.error('[crons] history', (e as Error).message); } };
  setTimeout(() => { tick(); fill(); }, 200).unref();
  setInterval(tick, 20_000).unref();
  setInterval(fill, HOUR).unref();
}
