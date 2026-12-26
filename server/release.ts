/** What Git knows about newer versions of this app. Nothing here changes a file of the app. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { latest } from '../shared/update.ts';
import { childEnv, program } from './system.ts';

export const APP = path.join(import.meta.dirname, '..');
export const versionOf = (app: string): string => { try { return String(JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version); } catch { return '0.0.0'; } };

/** The way out to the internet, where a computer needs one. */
const PROXY = ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSH_AUTH_SOCK'];
export const helperEnv = (more = PROXY) => ({ ...childEnv(), ...Object.fromEntries(more.filter((k) => process.env[k]).map((k) => [k, process.env[k]!])) });
/** Never asks for a name or a password: nobody is there to type one. */
export function git(app: string, args: string[], timeout = 30_000): Promise<string> {
  return new Promise((ok, no) => {
    const bin = program('git'); if (!bin) return no(new Error('Git was not found on this computer'));
    const p = execFile(bin, args, { cwd: app, encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 16e6, env: { ...helperEnv(), LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' } }, (e, out, err) => (e ? no(new Error((err || e.message).trim().slice(-600))) : ok(out)));
    p.stdin?.end();
  });
}
const yes = (p: Promise<unknown>) => p.then(() => true, () => false);

/** Where new versions come from: the place this copy was cloned from. In a copy of your own, call this project `upstream`. */
async function source(app: string): Promise<string> { const all = (await git(app, ['remote'])).split(/\s+/).filter(Boolean); const from = ['upstream', 'origin'].find((r) => all.includes(r)) ?? all[0]; if (!from) throw new Error('This copy does not know where it came from'); return from; }
/** Is the app's folder itself a clone? One that only sits inside someone's repository is not. */
export async function cloned(app: string): Promise<boolean> { try { return fs.realpathSync.native((await git(app, ['rev-parse', '--show-toplevel'])).trim()) === fs.realpathSync.native(app); } catch { return false; } }
/** The latest version there is, by its tag. */
export const newest = async (app: string): Promise<string | null> => latest(await git(app, ['ls-remote', '--tags', '--refs', await source(app), 'v*']));

/** Kept under a name of its own, so tags they made themselves are never touched. */
const ref = (version: string) => `refs/hermes-pwa/v${version}`;
export async function fetchVersion(app: string, version: string): Promise<void> {
  const from = await source(app); const short = (await git(app, ['rev-parse', '--is-shallow-repository'])).trim() === 'true';
  await git(app, ['fetch', '--quiet', '--no-tags', ...(short ? ['--unshallow'] : []), from, `+refs/tags/v${version}:${ref(version)}`], 10 * 60_000);
}
/** One file as it is in that version. */
export const fileIn = (app: string, version: string, file: string) => git(app, ['show', `${ref(version)}:${file}`]);

export type Way = { /** The commit to go to. */ to: string } | { no: 'changed' | 'node' };
/** Can that version be put in place without losing anything? Needs `fetchVersion` first. */
export async function way(app: string, version: string): Promise<Way> {
  const head = (await git(app, ['rev-parse', 'HEAD'])).trim(); const tag = (await git(app, ['rev-parse', `${ref(version)}^{commit}`])).trim();
  const inside = (a: string, b: string) => yes(git(app, ['merge-base', '--is-ancestor', a, b]));
  if ((await git(app, ['status', '--porcelain', '--untracked-files=no'])).trim()) return { no: 'changed' };
  // Fetched by hand but never installed: what is here already has it.
  const to = (await inside(tag, head)) ? head : (await inside(head, tag)) ? tag : null; if (!to) return { no: 'changed' };
  const needs = /\d+/.exec(String(JSON.parse(await git(app, ['show', `${to}:package.json`])).engines?.node ?? ''))?.[0];
  return needs && Number(needs) > parseInt(process.versions.node) ? { no: 'node' } : { to };
}

/** Moves the app's files on to a later commit. Git stops half way when it may not write one of them, and then those it did write are put back. `clean`: all of them are. */
export async function forward(app: string, head: string, to: string): Promise<void> {
  const names = async (kind: string) => (await git(app, ['diff', '--name-only', '-z', '--no-renames', `--diff-filter=${kind}`, head, to])).split('\0').filter(Boolean);
  const fresh = (await names('A')).filter((f) => !fs.existsSync(path.join(app, f)));
  try { await git(app, ['merge', '--ff-only', '--quiet', to], 120_000); } catch (e) {
    for (const f of fresh) try { fs.rmSync(path.join(app, f), { force: true }); } catch { /* said below */ }
    const old = await names('a').catch(() => []); for (let i = 0; i < old.length; i += 100) await git(app, ['checkout', '--quiet', head, '--', ...old.slice(i, i + 100)], 120_000).catch(() => {});
    throw Object.assign(e as Error, { clean: await git(app, ['status', '--porcelain', '--untracked-files=no']).then((x) => !x.trim(), () => false) });
  }
}

/** What a running update writes down, and the app reads, also after it was restarted by it. */
export interface Run { state: 'running' | 'done' | 'failed'; step: 'get' | 'try' | 'switch' | 'back'; from: string; to: string; at: number; /** 0: asked for, not started yet. */ pid: number; text?: string; note?: string }
export const runFile = (data: string) => path.join(data, 'update.json');
export function writeRun(data: string, r: Run) { const f = runFile(data); fs.writeFileSync(`${f}.new`, `${JSON.stringify(r)}\n`, { mode: 0o600 }); fs.renameSync(`${f}.new`, f); }
export function readRun(data: string): Run | null { try { const r = JSON.parse(fs.readFileSync(runFile(data), 'utf8')); return r && ['running', 'done', 'failed'].includes(r.state) ? r : null; } catch { return null; } }
const HOUR = 60 * 60_000;
/** Is it really still going? A computer that was switched off in the middle leaves the file as it was. */
export function going(r: Run | null): boolean {
  if (r?.state !== 'running') return false; if (!r.pid) return Date.now() - r.at < 90_000; if (Date.now() - r.at > HOUR) return false;
  try { process.kill(r.pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}
