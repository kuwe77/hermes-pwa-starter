/** Everything that differs between Linux, macOS and Windows while the app runs. What differs when it is installed is in bin/service.ts. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const WINDOWS = process.platform === 'win32';

/** Where Hermes keeps its data when nobody says otherwise. A bot's own profile folder sits inside it. */
export function hermesHome(env: NodeJS.ProcessEnv = process.env, platform = process.platform, home = os.homedir()): string {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const usual = platform === 'win32' ? p.join(env.LOCALAPPDATA || p.join(home, 'AppData', 'Local'), 'hermes') : p.join(home, '.hermes');
  // Hermes sets HERMES_HOME for the commands it runs, and for a bot with its own profile that is the profile, not Hermes.
  return (env.HERMES_HOME?.trim() || usual).replace(/[\\/]profiles[\\/][^\\/]+[\\/]*$/, '');
}

/** One letter for one letter, as Windows does it. JavaScript makes two of some, such as the Turkish capital İ. */
const lower = (c: string) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; };

/** Where the running Hermes listens, the way its own CLI finds it: a pipe on Windows, else a socket in its folder or the place named beside it. */
export function gatewayAddress(home: string, platform = process.platform): string {
  if (platform === 'win32') {
    let real = home; try { real = fs.realpathSync.native(home); } catch { /* not made yet */ }
    return `\\\\.\\pipe\\hermes-gateway-${createHash('sha256').update([...real.replaceAll('/', '\\')].map(lower).join('')).digest('hex').slice(0, 16)}`;
  }
  const direct = path.join(home, 'gateway.sock'); const mine = (f: string, kind: 'isSocket' | 'isFile') => { try { const s = fs.lstatSync(f); return s[kind]() && s.uid === process.getuid!() && !(s.mode & 0o077); } catch { return false; } };
  if (mine(direct, 'isSocket')) return direct;
  const note = path.join(home, 'gateway.sock.path');
  if (mine(note, 'isFile')) { const at = fs.readFileSync(note, 'utf8').trim(); if (path.isAbsolute(at) && mine(at, 'isSocket')) return at; }
  return direct;
}

/** What a helper program needs to start, and nothing else that may be in this one's environment. */
export function childEnv(): Record<string, string> {
  const keep = WINDOWS ? ['PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'COMSPEC', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH'] : ['HOME', 'PATH', 'USER', 'LANG', 'TMPDIR'];
  return Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
}

/** A program on the PATH, or in one of the usual folders a background service does not have on its PATH. */
export function program(name: string, more: string[] = []): string | null {
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), ...(WINDOWS ? [] : [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']), ...more];
  return dirs.filter((d) => path.isAbsolute(d)).map((d) => path.join(d, WINDOWS ? `${name}.exe` : name)).find((f) => fs.existsSync(f)) ?? null;
}

/** `~/x` as a full path. */
export const fromHome = (p: string) => (/^~[\\/]/.test(p) ? path.join(os.homedir(), p.slice(2)) : p);
