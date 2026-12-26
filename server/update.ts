/** Looks for a new version once a day, and starts the update when they ask for it. The update itself is bin/update.ts: it has to go on while this app is stopped. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { apart, keeps, said, service } from '../bin/service.ts';
import { later, news, parts, type News, type UpdatePage } from '../shared/update.ts';
import { HttpError } from './cards.ts';
import { DATA_DIR, HERMES_HOME } from './config.ts';
import type { Ctx, Env } from './ctx.ts';
import { body } from './body.ts';
import { APP, cloned, fetchVersion, fileIn, going, helperEnv, newest, readRun, versionOf, way, writeRun, type Run } from './release.ts';
import { program } from './system.ts';

const HOUR = 60 * 60_000; const DAY = 24 * HOUR;
export interface UpdateDeps { app: string; data: string; /** Is this the copy that runs in the background here? */ installed(): boolean; /** The version that was put in place, when the installer wrote it down. */ version?(): string | null; launch(version: string): void }
interface Seen { at: number; next: string | null; news: News[]; trouble: string | null }

const installedHere = () => { try { return fs.realpathSync.native(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'installed.json'), 'utf8')).app) === fs.realpathSync.native(APP) && fs.existsSync(service().file) && keeps(); } catch { return false; } };
/** The Node.js this runs on may be gone from its place after an update of its own. */
const node = () => (fs.existsSync(process.execPath) ? process.execPath : program('node') ?? process.execPath);
/** On Linux these are written in a command that others on the computer can read, and a proxy can have a password in it. systemd hands its own on by itself. */
const HERE: UpdateDeps = { app: APP, data: DATA_DIR, installed: installedHere, version: () => { try { return installedHere() ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'installed.json'), 'utf8')).version ?? null : null; } catch { return null; } }, launch: (v) => apart(node(), [path.join('bin', 'run.mjs'), 'update', v], APP, { ...helperEnv(process.platform === 'linux' ? [] : undefined), HERMES_HOME, ...(process.env.HERMES_PWA_DATA ? { HERMES_PWA_DATA: DATA_DIR } : {}) }) };

export function createUpdate(ctx: Ctx, deps: UpdateDeps = HERE) {
  const { db, bus, settings } = ctx; const { app, data } = deps;
  /** Read once: from here on the files may already be those of the next version. Files that were pulled by hand are newer than what was installed, and the button then finishes that. */
  const put = deps.version?.(); const version = put && parts(put) ? put : versionOf(app); const from = db.prepare("SELECT value FROM kv WHERE key='update'"); const to = db.prepare("INSERT INTO kv(key,value) VALUES('update',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const seen = (): Seen | null => { try { return JSON.parse((from.get() as { value: string }).value); } catch { return null; } };
  /** The newer version that was found, if there is one. */
  const next = (): string | null => { const n = seen()?.next; return n && later(n, version) ? n : null; };

  let looking: Promise<void> | null = null; let tried = 0;
  const look = () => (looking ??= (async () => {
    tried = Date.now(); const was = next(); const old = seen(); let s: Seen = { at: tried, next: null, news: [], trouble: null };
    try {
      if (!(await cloned(app))) throw new Error('not a clone');
      s.next = await newest(app);
      if (s.next && later(s.next, version)) { await fetchVersion(app, s.next); s.news = news(await fileIn(app, s.next, 'CHANGELOG.md').catch(() => ''), version, s.next); }
    } catch (e) {
      // What was found before stays, and it is not counted as today's look.
      const why = (e as Error).message; console.error('[update]', why);
      s = { at: old?.at ?? 0, next: old?.next ?? null, news: old?.news ?? [], trouble: why === 'not a clone' ? 'This copy was not made with Git, so it cannot look for new versions.' : 'Could not look for a new version. Is the computer online?' };
    }
    to.run(JSON.stringify(s)); if (next() !== was) bus.emit({ type: 'update', version: next() });
  })().finally(() => { looking = null; }));

  /** Why the button cannot do it, or null. */
  async function no(v: string): Promise<UpdatePage['no']> {
    if (!deps.installed()) return { text: 'This copy does not run in the background, so the app cannot restart itself. Hermes can update it for you.', ask: true };
    try {
      const w = await way(app, v); if ('to' in w) return null;
      return w.no === 'node' ? { text: 'This version needs a newer Node.js on your computer. Hermes can put that in and update the app.', ask: true } : { text: 'You, or Hermes, changed the app on this computer. The button would have to undo that, so it leaves it alone. Hermes can bring the new version in and keep your changes.', ask: true };
    } catch (e) { console.error('[update]', (e as Error).message); return { text: 'Git could not read the app’s folder. Hermes can look at it.', ask: true }; }
  }
  const done = (r: Run): UpdatePage['run'] => (r.to === version ? { state: 'done', to: r.to, at: r.at, news: news(changelog(), r.from, r.to), note: Date.now() - r.at < DAY ? r.note ?? null : null } : null);
  async function page(): Promise<UpdatePage> {
    const s = seen(); const n = next(); const r = readRun(data); const on = going(r);
    const run: UpdatePage['run'] = !r ? null : on ? { state: 'running', step: r.step, to: r.to }
      // Cut off after the new version was put in place: that is all there was to do.
      : r.state === 'running' && r.to === version ? done(r) : r.state === 'running' ? { state: 'failed', to: r.to, at: r.at, text: r.pid ? 'The update stopped half way. The app runs, but ask Hermes to check it.' : 'The update did not start.' }
      : r.state === 'done' ? done(r)
      // Once that version is here after all, how it once failed no longer matters.
      : later(r.to, version) ? { state: 'failed', to: r.to, at: r.at, text: r.text ?? 'It did not work.' } : null;
    return { version, next: n ? { version: n, news: s!.news } : null, no: n && !on ? await no(n) : null, checkedAt: s?.at || null, trouble: s?.trouble ?? null, run };
  }
  const changelog = () => { try { return fs.readFileSync(path.join(app, 'CHANGELOG.md'), 'utf8'); } catch { return ''; } };

  let starting: Promise<void> | null = null;
  /** A second tap waits for the first one, and starts nothing. */
  const start = (v: unknown) => (starting ??= (async () => {
    if (going(readRun(data))) return;
    const n = next(); if (!n || v !== n) throw new HttpError(409, n ? `Version ${n} is out now. Look again, then update.` : 'You already have the newest version', 'changed');
    const not = await no(n); if (not) throw new HttpError(409, not.text, 'cannot');
    const r = { state: 'running', step: 'get', from: version, to: n, at: Date.now(), pid: 0 } as const; writeRun(data, r);
    try { deps.launch(n); } catch (e) { console.error('[update]', said(e)); writeRun(data, { ...r, state: 'failed', text: 'The computer did not let the app start its own update. Nothing was changed. Hermes can do it for you.' }); }
  })().finally(() => { starting = null; }));
  /** Hermes does it, in the direct chat, where they can see it and answer. */
  async function ask(): Promise<string> {
    const n = next(); const r = readRun(data); if (going(r)) throw new HttpError(409, 'An update is running already', 'busy'); const bad = r && r.state !== 'done' && later(r.to, version); const v = n ?? (bad ? r.to : null); if (!v) throw new HttpError(409, 'You already have the newest version', 'changed');
    const why = await no(v); const topicId = ctx.topics.fromDeliver('dm') ?? (await ctx.topics.create('Update')).id;
    const about = `the Hermes PWA, the app I am writing this in. It is in the folder ${app}`; const finish = deps.installed() ? 'Then run "npm run app:update" there. It tries the version out first and only then puts it in place' : 'Then run "npm run app:install" there';
    await ctx.topics.send(topicId, { clientId: `update-${randomUUID()}`, asked: true, text: why
      ? `Please update ${about}. The new version is ${v}, and the Update button could not do it: ${why.text}\n\nLook first at what was changed in that folder, and keep it. Do not throw anything of mine away. Fetch the tag v${v} from the project and merge it. If something clashes, ask me. ${finish}. The app is away for a moment while that runs. Tell me in a few plain words how it went.`
      : `Please find out why version ${v} could not be put in place in ${about}. The Update button tried it, and what happened is in ${path.join(data, 'logs', 'update.log')}.\n\nOnly look at first, and do not install, merge or undo anything yet. The app runs now, and it should stay that way. Tell me in a few plain words what is wrong and what you would do about it, and wait for my OK.` });
    return topicId;
  }
  /** Looks once a day, again an hour later when it could not, and never in a copy that is only being worked on. */
  const due = () => { if (settings.get().updates && deps.installed() && Date.now() - (seen()?.at ?? 0) > DAY && Date.now() - tried > HOUR) look().catch((e) => console.error('[update]', (e as Error).message)); };
  return { version, next, look, page, start, ask, due };
}

export function register(app: Hono<Env>, ctx: Ctx, deps?: UpdateDeps) {
  const u = createUpdate(ctx, deps); const did = (c: any, what: string, more = '') => ctx.audit(c.var.device?.id ?? null, `update.${what}`, more);
  app.get('/api/update', async (c) => c.json(await u.page()));
  app.post('/api/update/look', async (c) => { await u.look(); return c.json(await u.page()); });
  app.post('/api/update', async (c) => { const { version } = await body(c); did(c, 'start', String(version)); await u.start(version); return c.json(await u.page()); });
  app.post('/api/update/ask', async (c) => { did(c, 'ask'); return c.json({ topicId: await u.ask() }); });
  setTimeout(u.due, 2 * 60_000).unref(); setInterval(u.due, HOUR + 60_000).unref();
  return u;
}
