/** `npm run app:update`: brings the app to the newest version, and the Update button starts it too. The new version is fetched, built and started once in `.update`, beside the running app, and only then put in its place. If it does not run there, the old one is put back. */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DATA_DIR, HERMES_HOME } from '../server/config.ts';
import { cloned, fetchVersion, forward, git, going, newest, readRun, versionOf, way, writeRun, type Run } from '../server/release.ts';
import { later, parts } from '../shared/update.ts';
import type { Installed } from './check.ts';
import { complete, gone, move, npmScript } from './parts.ts';
import { keeps, said, service } from './service.ts';
import { state } from './tailscale.ts';

const APP = path.join(import.meta.dirname, '..'); process.chdir(APP);
const WORK = path.join(APP, '.update'); const NEXT = path.join(WORK, 'next'); const OLD = path.join(WORK, 'old'); const MODULES = path.join(APP, 'node_modules'); const DIST = path.join(APP, 'dist');
const NOTE = path.join(DATA_DIR, 'installed.json'); const LOG = path.join(DATA_DIR, 'logs', 'update.log');
/** Words for the person. Everything else goes to the log. */
class Told extends Error {}
const asked = process.argv[3];
/** The version that runs. The files may be newer already, when they were pulled by hand and never installed. */
const from = (() => { try { return (JSON.parse(fs.readFileSync(NOTE, 'utf8')) as Installed).version ?? versionOf(APP); } catch { return versionOf(APP); } })();
let run: Run | null = null; let log = -1; let keep = false;
const write = (line: string) => { if (log >= 0) fs.writeSync(log, `${new Date().toISOString()} ${line}\n`); };
const SAYS = { get: 'Getting the new version', try: 'Building it and trying it beside the app', switch: 'Putting it in place. The app is away for a moment', back: 'It did not work. Putting the old version back' };
const step = (s: Run['step']) => { run = { ...run!, step: s, pid: process.pid }; writeRun(DATA_DIR, run); write(`== ${SAYS[s]}`); console.log(SAYS[s]); };

/** `npm run` tells what it starts which folder it is in, and an npm that starts in another folder would believe it. */
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(npm_(package_|lifecycle_|command$|config_local_prefix$)|INIT_CWD$)/i.test(k)));
let busy: ChildProcess | null = null;
/** Runs one of our own commands with its words in the log. Returns how it ended: 0 is well. It gets a group of its own, so Ctrl+C reaches only us. */
function node(args: string[], cwd: string, env: Record<string, string> = {}, minutes = 20): Promise<number> {
  write(`> ${args.join(' ')}`);
  return new Promise((ok) => { const p = spawn(process.execPath, args, { cwd, stdio: ['ignore', log, log], windowsHide: true, timeout: minutes * 60_000, killSignal: 'SIGKILL', detached: process.platform !== 'win32', env: { ...ENV, ...env } }); busy = p; p.on('error', (e) => { write(e.message); ok(-1); }); p.on('exit', (code) => { busy = null; write(`ended with ${code}`); ok(code ?? -1); }); });
}
const answers = (port: number, at: string) => fetch(`http://localhost:${port}${at}`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Up, and still up a little later: one that falls over right away would start again and again. */
async function healthy(port: number, seconds = 45): Promise<boolean> { for (let i = 0; i < seconds * 2; i++) { if (await answers(port, '/api/auth/state')) { await wait(3000); return answers(port, '/'); } await wait(500); } return false; }
const spare = () => new Promise<number>((ok, no) => { const s = net.createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as net.AddressInfo; s.close(() => ok(port)); }); });

/** Starts the new version once with empty data and no Hermes, so nothing of theirs is touched. */
async function tryOut(): Promise<boolean> {
  const data = path.join(WORK, 'try'); const port = await spare(); fs.mkdirSync(path.join(data, 'hermes'), { recursive: true });
  const p = spawn(process.execPath, [path.join(NEXT, 'server', 'index.ts')], { cwd: NEXT, stdio: ['ignore', log, log], windowsHide: true, env: { ...process.env, HERMES_PWA_DATA: data, HERMES_HOME: path.join(data, 'hermes'), HERMES_PWA_CONFIG: path.join(data, 'config.json'), HERMES_PWA_DIST: path.join(NEXT, 'dist'), HERMES_PWA_PORT: String(port), HERMES_PWA_ORIGIN: `http://localhost:${port}` } });
  const over = new Promise<false>((ok) => { p.once('exit', () => ok(false)); p.once('error', () => ok(false)); });
  try { return await Promise.race([healthy(port, 90), over]); } finally { p.kill('SIGKILL'); await over; }
}

/** What an update that was cut off left behind. Its packages go back first, if the app has none. */
async function tidy() {
  if (!fs.existsSync(MODULES) && fs.existsSync(path.join(OLD, 'node_modules'))) await move(path.join(OLD, 'node_modules'), MODULES);
  gone(WORK); await git(APP, ['worktree', 'prune']).catch(() => {});
}

async function main() {
  if (asked && !parts(asked)) throw new Told('That is not a version.');
  if (!(await cloned(APP))) throw new Told('This copy was not made with Git, so it cannot update itself.');
  const to = asked ?? (await newest(APP).catch(() => { throw new Told('Could not look for a new version. Is the computer online?'); }));
  if (!to || !later(to, from) && !asked) { console.log(`You have the newest version, ${from}.`); return; }
  const was = readRun(DATA_DIR); if (going(was) && was!.pid) throw new Told('An update is already running.');
  let last: Installed; const svc = service(); try { last = JSON.parse(fs.readFileSync(NOTE, 'utf8')); } catch { throw new Told('The app is not installed yet. Run: npm run app:install'); }
  if (!keeps()) throw new Told('This computer has no systemd, so the app cannot be stopped and started from here. Do it by hand: git pull --ff-only, npm ci, npm run build, and then start the app again.');
  if (!fs.existsSync(svc.file) || fs.realpathSync.native(last.app) !== fs.realpathSync.native(APP)) throw new Told('The app that runs on this computer is not this copy.');

  fs.mkdirSync(path.dirname(LOG), { recursive: true, mode: 0o700 }); log = fs.openSync(LOG, 'w', 0o600);
  run = { state: 'running', step: 'get', from: was?.state === 'running' && !was.pid ? was.from : from, to, at: Date.now(), pid: process.pid }; step('get');
  // The installer needs it, and would only say so after everything else.
  if (!state()?.on) throw new Told('Tailscale is not connected on your computer, and the update needs it. Nothing was changed.');
  await tidy();
  await fetchVersion(APP, to).catch((e) => { write(said(e)); throw new Told('The new version could not be downloaded. Nothing was changed. Is the computer online?'); });
  const w = await way(APP, to); if ('no' in w) throw new Told(w.no === 'node' ? 'This version needs a newer Node.js. Nothing was changed.' : 'The app was changed on this computer, and the update would undo that. Nothing was changed.');
  await git(APP, ['worktree', 'add', '--quiet', '--force', '--detach', NEXT, w.to], 120_000);
  // Its own packages only when they differ. Otherwise Node.js finds the ones of the app, one folder up.
  const fresh = !complete(path.join(NEXT, 'package-lock.json'), MODULES);
  if (fresh) { const npm = npmScript(last.npm); if (!npm) throw new Told('npm was not found on this computer, and this version needs new packages. Nothing was changed.'); if (await node([npm, 'ci'], NEXT)) throw new Told('The packages of the new version could not be downloaded. Nothing was changed. Is the computer online, with room on its disk?'); }

  step('try');
  if (await node([path.join(fresh ? NEXT : APP, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], NEXT) || !(await tryOut())) throw new Told('The new version did not run on this computer when it was tried out. Nothing was changed.');

  step('switch');
  fs.mkdirSync(OLD, { recursive: true }); if (fs.existsSync(DIST)) fs.cpSync(DIST, path.join(OLD, 'dist'), { recursive: true, preserveTimestamps: true });
  const head = (await git(APP, ['rev-parse', 'HEAD'])).trim(); const begin = fs.readFileSync(svc.file); const note = fs.readFileSync(NOTE);
  const port = () => (JSON.parse(fs.readFileSync(NOTE, 'utf8')) as Installed).port;
  const install = async (built: string) => (await node([path.join('bin', 'run.mjs'), 'install'], APP, { HERMES_PWA_BUILT: built }, 10)) === 0;
  /** Without the installer, which also opens the address and gives up when it cannot, for example because Tailscale went off. */
  const start = async () => { try { svc.pause(APP); } catch { /* it was not running */ } try { svc.start({ app: APP, node: process.execPath, log: path.join(DATA_DIR, 'logs', 'app.log'), env: {} }); } catch (e) { write(said(e)); } return healthy(port()); };
  /** Going back goes on when one part of it fails: an app that runs matters more than a tidy folder. */
  const part = async (f: () => unknown) => { try { await f(); return true; } catch (e) { write(said(e)); return false; } };
  // Windows does not let go of a file that is in use, and nothing should look for a package while they change. Only from here on would a computer that goes off find new files, and for as short as it can be.
  if (fresh) svc.pause(APP);
  if (w.to !== head) await forward(APP, head, w.to).catch(async (e) => {
    write(said(e)); if (fresh) await start(); const why = /untracked working tree files/.test(said(e)) ? 'The new files clash with files that were added to the app’s folder.' : 'The new files could not be written in the app’s folder.';
    throw new Told((e as { clean?: boolean }).clean ? `${why} Nothing was changed.` : `${why} Some of them are there now, so do not restart the computer before Hermes has looked at it.`);
  });
  try {
    if (fresh) { await move(MODULES, path.join(OLD, 'node_modules')); await move(path.join(NEXT, 'node_modules'), MODULES); }
    if (!(await install(path.join(NEXT, 'dist'))) || !(await healthy(port()))) throw new Error('It did not start');
  } catch (e) {
    write(said(e));
    // Pulled by hand before this: the older files are not known, and may have had changes of theirs.
    if (w.to === head) { await part(async () => { if (!fs.existsSync(MODULES)) await move(path.join(OLD, 'node_modules'), MODULES); }); const up = await start(); keep = !up; throw new Told(up ? `Version ${to} runs, but putting it in place did not finish. Ask Hermes to look.` : `Version ${to} was in the app’s folder already, and it does not start. Ask Hermes in Telegram to look at ${LOG}.`); }
    step('back'); await part(() => svc.pause(APP));
    let old = await part(() => git(APP, ['reset', '--keep', '--quiet', head], 120_000));
    if (old) {
      if (fs.existsSync(path.join(OLD, 'node_modules'))) old = await part(async () => { if (fs.existsSync(MODULES)) await move(MODULES, path.join(WORK, 'new_modules')); await move(path.join(OLD, 'node_modules'), MODULES); });
      await part(() => { if (fs.existsSync(path.join(OLD, 'dist'))) { gone(DIST); fs.cpSync(path.join(OLD, 'dist'), DIST, { recursive: true, preserveTimestamps: true }); } });
    }
    await part(() => { fs.writeFileSync(svc.file, begin); fs.writeFileSync(NOTE, note); });
    let up = old && await install(path.join(OLD, 'dist')) && await healthy(port());
    if (!up) { await part(() => { fs.writeFileSync(svc.file, begin); fs.writeFileSync(NOTE, note); }); up = await start(); }
    if (up && old) throw new Told(`Version ${to} could not be put in place on this computer, so ${from} is back.`);
    keep = true; throw new Told(`${up ? `Version ${to} could not be put in place, and not everything of ${from} could be put back. The app runs, but ask Hermes` : `Version ${to} did not start, and ${from} does not start either. Ask Hermes in Telegram`} to look at ${LOG} and at ${APP}.`);
  }

  // The plugin in Hermes comes from the same folder. One that is not there, is switched off, or was changed by hand stays that way.
  const plugin = await node([path.join('bin', 'run.mjs'), 'plugin', '--again'], APP, { HERMES_HOME }, 3);
  await tidy().catch((e) => write(said(e)));
  run = { ...run!, state: 'done', note: !plugin ? undefined : plugin === 3 ? 'The app’s plugin in Hermes was changed on this computer, so it was left as it is.' : 'Hermes could not take the app’s new plugin right away. It does when it next restarts.' }; writeRun(DATA_DIR, run); write('== Done');
  console.log(`\nVersion ${to} is running.${run.note ? `\n${run.note}` : ''}`);
}

process.on('SIGHUP', () => {}); // the window it was started from may close
// Once files are being swapped it is finished first. Before that nothing was changed, and stopping is fine.
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { if (run?.state === 'running' && (run.step === 'switch' || run.step === 'back')) { console.log('One moment, the app is being put in place.'); return; } try { if (busy?.pid) process.platform === 'win32' ? busy.kill() : process.kill(-busy.pid, 'SIGKILL'); } catch { /* it just ended */ } if (run?.state === 'running') writeRun(DATA_DIR, { ...run, state: 'failed', text: 'The update was stopped. Nothing was changed.' }); process.exit(1); });
main().catch(async (e) => {
  const text = e instanceof Told ? e.message : 'Something unexpected went wrong. Hermes can look at what happened.'; write(`${text}\n${(e as Error).stack}`);
  // Before it says so: they can try again the moment they read it.
  if (run && !keep) await tidy().catch((x) => write(said(x)));
  const r = run ?? (() => { const x = readRun(DATA_DIR); return x?.state === 'running' && !x.pid ? x : null; })(); if (r) writeRun(DATA_DIR, { ...r, state: 'failed', text });
  console.error(`${text}${log >= 0 ? `\n(What happened: ${LOG})` : ''}`); process.exitCode = 1;
});
