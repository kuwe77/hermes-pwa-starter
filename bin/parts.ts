/** The packages the app is built from, and npm, which fetches them. */
import fs from 'node:fs';
import path from 'node:path';
import { program } from '../server/system.ts';

/** Is everything `lock` asks for in this node_modules, in that version? Parts for other systems are marked optional and may be missing. */
export function complete(lock = 'package-lock.json', modules = 'node_modules'): boolean {
  const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8')).packages as Record<string, { version?: string; optional?: boolean }>;
  try { const have = read(path.join(modules, '.package-lock.json')); return Object.entries(read(lock)).every(([dir, p]) => !dir || (have[dir] ? have[dir].version === p.version && fs.existsSync(path.join(modules, '..', dir, 'package.json')) : !!p.optional)); } catch { return false; }
}
/** npm itself, a script. The background service has no npm around it, so the installer writes down which one it was started with (`noted`), and otherwise it is looked for beside Node.js. */
export function npmScript(noted?: string): string | null {
  const js = (f?: string | null) => (f && /\.[cm]?js$/.test(f) && fs.existsSync(f) ? f : null); const real = (f: string | null) => { try { return f && fs.realpathSync(f); } catch { return null; } };
  const at = path.dirname(process.execPath); const cli = path.join('node_modules', 'npm', 'bin', 'npm-cli.js');
  return js(process.env.npm_execpath) ?? js(noted) ?? js(path.join(at, cli)) ?? js(path.join(at, '..', 'lib', cli)) ?? js(real(program('npm')));
}
/** On Windows a folder can be held for a moment by a virus scanner or the running app. */
export const move = async (from: string, to: string) => { for (let i = 0; ; i++) try { return fs.renameSync(from, to); } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 250)); } };
export const gone = (dir: string) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
