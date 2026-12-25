/** `npm run app:install`: installs or updates the app on this computer. Build, background service, private address. Safe to run again. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, HERMES_HOME } from '../server/config.ts';
import { hermesHome, program } from '../server/system.ts';
import { check } from './check.ts';
import { said, service, type About } from './service.ts';
import { how } from './how.ts';
import { letIn, own, startOwn } from './own.ts';
import { APPROVE, mayServe, NO_ADMIN, serve, served, signedOut, state, tailscale, trusted, typed } from './tailscale.ts';

const APP = path.join(import.meta.dirname, '..'); process.chdir(APP);
const node = (...args: string[]) => { if (spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true }).status !== 0) throw new Error(`This step failed: ${path.basename(args[0])} ${args[1] ?? ''}`); };
/** Homebrew's own path has the version in it and is gone after its next update, so there the name on the PATH is used. Nowhere else: some version managers put a link there that lives as long as the window. */
const NODE = (() => { const f = /[\\/]Cellar[\\/]/.test(process.execPath) ? program('node') : null; try { if (f && fs.realpathSync(f) === fs.realpathSync(process.execPath)) return f; } catch { /* use this one */ } return process.execPath; })();
/** On Windows a folder can be held for a moment by a virus scanner or the running app. */
const move = async (from: string, to: string) => { for (let i = 0; ; i++) try { return fs.renameSync(from, to); } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 250)); } };
const gone = (dir: string) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });

/** Is everything package-lock.json asks for here, in that version? Parts for other systems are marked optional and may be missing. */
function complete(): boolean {
  const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8')).packages as Record<string, { version?: string; optional?: boolean }>;
  try { const have = read('node_modules/.package-lock.json'); return Object.entries(read('package-lock.json')).every(([dir, p]) => !dir || (have[dir] ? have[dir].version === p.version && fs.existsSync(path.join(dir, 'package.json')) : !!p.optional)); } catch { return false; }
}
/** Built beside the running copy and swapped in whole, so a phone never gets half a build. Files of earlier builds stay two weeks, for pages still open on them. */
async function build() {
  gone('dist.next'); gone('dist.old');
  node(path.join('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn', '--outDir', 'dist.next', '--emptyOutDir');
  if (fs.existsSync('dist/assets')) {
    const old = Date.now() - 14 * 86_400_000;
    for (const f of fs.readdirSync('dist/assets')) { const from = path.join('dist/assets', f); const to = path.join('dist.next/assets', f); const s = fs.statSync(from); if (s.isFile() && s.mtimeMs > old && !fs.existsSync(to)) { fs.copyFileSync(from, to); fs.utimesSync(to, s.atime, s.mtime); } }
  }
  if (fs.existsSync('dist')) await move('dist', 'dist.old');
  await move('dist.next', 'dist'); gone('dist.old');
}

try {
  const svc = service();
  if (!fs.existsSync(HERMES_HOME)) throw new Error(`Hermes was not found in ${HERMES_HOME}. Install and run Hermes first.`);
  const linux = process.platform === 'linux';
  if (!tailscale()) throw new Error(linux ? 'Tailscale is needed for a private address. Run: npm run tailscale' : 'Tailscale is needed for a private address: https://tailscale.com/download');
  if (own()) { startOwn(!served()); for (let i = 0; i < 40 && !served(); i++) await new Promise((r) => setTimeout(r, 500)); }
  if (mayServe() === false) throw new Error(NO_ADMIN);
  // Right after a start it needs a moment to connect. Waiting for a person is something else, and is said here, before anything is changed.
  let ts = state(); for (let i = 0; i < 20 && ts && !ts.on && !ts.link && !ts.approve; i++) { await new Promise((r) => setTimeout(r, 500)); ts = state(); }
  if (ts && !ts.on) throw new Error(ts.approve ? APPROVE : signedOut());
  if (!fs.existsSync(path.join(DATA_DIR, 'config.json'))) await import('./setup.ts');
  const now = served(); if (!now) throw new Error(`Tailscale did not answer. ${linux ? 'Run: npm run tailscale' : 'Turn it on, sign in, then run this again.'}`);
  // Stops here, before anything is changed, when a port or the address belongs to something else.
  const { port, https, origin, last } = await check(DATA_DIR, APP, fs.existsSync(svc.file), now);
  const at = new URL(origin); const name = ts?.name.toLowerCase();
  if (name && at.hostname.endsWith('.ts.net') && at.hostname !== name) throw new Error(linux ? `This computer is now ${name} in Tailscale. Run: npm run tailscale` : `This computer is now ${name} in Tailscale. Change "origin" to https://${name}${at.port ? `:${at.port}` : ''}, then run this again.`);
  if (own() && https === port) throw new Error(`"port" and the port in "origin" are both ${port}. Pick another "port".`);
  if (last && last.https !== https && !own()) console.log(`Note: the old address on port ${last.https} stays open until you run: ${typed(`serve --https=${last.https} off`)}`);
  if (!complete()) {
    const npm = process.env.npm_execpath; if (!npm || !/\.[cm]?js$/.test(npm)) throw new Error('Start this with: npm run app:install');
    // The app has some of these files open, and Windows does not let go of a file that is in use.
    svc.stop(APP); node(npm, 'ci');
  }
  await build();
  const logs = path.join(DATA_DIR, 'logs'); fs.mkdirSync(logs, { recursive: true, mode: 0o700 });
  const env: Record<string, string> = {}; if (HERMES_HOME !== hermesHome({ LOCALAPPDATA: process.env.LOCALAPPDATA })) env.HERMES_HOME = HERMES_HOME; if (process.env.HERMES_PWA_DATA) env.HERMES_PWA_DATA = DATA_DIR;
  const about: About = { app: APP, node: NODE, log: path.join(logs, 'app.log'), env };
  svc.stop(APP);
  fs.mkdirSync(path.dirname(svc.file), { recursive: true }); fs.writeFileSync(svc.file, svc.text(about));
  // Written before the app starts, so running this again after a failed step knows its own port. The app reads the account from it too: that account signs in without a code.
  const who = state(); const login = trusted(who, own());
  if (who?.login && !login) console.log('Note: Tailscale runs here without a network device, so your other devices reach the app directly and it cannot tell who they are. So signing in needs a code here.');
  fs.writeFileSync(path.join(DATA_DIR, 'installed.json'), `${JSON.stringify({ app: APP, port, https, login })}\n`);
  if (NODE.startsWith(HERMES_HOME + path.sep)) console.log('Note: this uses the Node.js that came with Hermes. If the app stops after a Hermes update, run this again.');
  // The address is opened either way: without systemd the app can still be kept running by something else.
  let broke: unknown; try { const note = svc.start(about); if (note) console.log(note); } catch (e) { broke = e; }
  // On the app's own Tailscale a port without an entry leads to whatever listens there, so the old one is shut again, and the new one too when it cannot be opened.
  if (own()) { if (last && last.https !== https) await serve(last.https, 'off').catch(() => {}); await letIn(https); }
  try { await serve(https, `http://127.0.0.1:${port}`); } catch (e) { if (own()) await letIn().catch(() => {}); throw e; } if (broke) throw broke;
  let up = false; for (let i = 0; i < 40 && !up; i++) { up = await fetch(`http://localhost:${port}/api/auth/state`).then((r) => r.ok, () => false); if (!up) await new Promise((r) => setTimeout(r, 500)); }
  if (!up) throw new Error(`It did not start. See ${about.log}`);
  const { tailscaleSignIn: set } = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'config.json'), 'utf8')); const tap = login && (set === undefined || set === true);
  if (tap && set === undefined && last && last.login === undefined) console.log(`\nNew: a device on the Tailscale account ${login} now signs in without a code. Do other people use this computer? Then put "tailscaleSignIn": false in ${path.join(DATA_DIR, 'config.json')} and run this again.`);
  console.log(`\nIt is running.\n${tap ? how(origin, login) : `\n  App    ${origin}\n\n  To sign in on a phone, ask your Hermes for a code for the app in Telegram, or run: npm run pair`}`);
} catch (e) { console.error(`${said(e)}\n(Settings: ${path.join(DATA_DIR, 'config.json')})`); process.exit(1); }
