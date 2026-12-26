/** What the installer asks before it changes anything: are the settings usable, and are both ports free or already this app's? Changes nothing itself. */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

/** The parts of `tailscale serve status --json` this needs. */
export interface Served { Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>; TCP?: Record<string, unknown>; AllowFunnel?: Record<string, boolean> }
export interface Installed { app: string; port: number; https: number; login?: string; /** npm, for the Update button. */ npm?: string; /** Of the app that was installed. */ version?: string }

/** Reads the address the way the app does. Throws words a person can act on. */
export function address(origin: string): { origin: string; https: number } {
  const clean = origin.trim().replace(/\/+$/, '');
  if (!clean) throw new Error('No address yet. Turn Tailscale on, then run: npm run setup');
  let u: URL; try { u = new URL(clean); } catch { throw new Error('"origin" is not an address. It should look like https://my-computer.my-tailnet.ts.net:8447'); }
  if (/:443$/.test(clean)) throw new Error('Leave ":443" out of "origin": it is what an address without a port already means.');
  if (u.protocol !== 'https:' || u.origin !== clean) throw new Error('"origin" must be https, in small letters, with nothing after the port, such as https://my-computer.my-tailnet.ts.net:8447');
  return { origin: clean, https: Number(u.port) || 443 };
}

/** Why the address cannot be used, or null. `last` is what this installer set up before, so its own old entry is not taken for someone else's. */
export function trouble(served: Served, https: number, port: number, last: Installed | null): string | null {
  const here = (key: string) => key.endsWith(`:${https}`);
  if (Object.entries(served.AllowFunnel ?? {}).some(([k, on]) => on && here(k))) return `Port ${https} is open to the whole internet through Tailscale Funnel. Pick another port in "origin".`;
  const ours = new Set([port, ...(last?.https === https ? [last.port] : [])].map((p) => `http://127.0.0.1:${p}`));
  const web = Object.entries(served.Web ?? {}).filter(([k]) => here(k)).flatMap(([, v]) => Object.entries(v.Handlers ?? {}));
  const taken = web.length ? web.some(([at, h]) => at !== '/' || !ours.has(h.Proxy ?? '')) : !!served.TCP?.[String(https)];
  return taken ? `Tailscale already serves something else on port ${https}. Pick another port in "origin".` : null;
}

/** Is something already answering there? macOS lets two programs share a port when one listens on every address, so trying to listen is not enough. */
const answers = (port: number, host: string) => new Promise<boolean>((ok) => { const s = net.connect({ port, host, timeout: 1500 }); const end = (v: boolean) => { s.destroy(); ok(v); }; s.once('connect', () => end(true)); s.once('error', () => end(false)); s.once('timeout', () => end(false)); });
/** Can the app have this port? */
export const free = async (port: number) => !(await answers(port, '127.0.0.1')) && !(await answers(port, '::1')) && new Promise<boolean>((ok) => { const s = net.createServer(); s.once('error', () => ok(false)); s.listen(port, '127.0.0.1', () => s.close(() => ok(true))); });

/** Windows does not mind how a folder's name is spelt. */
const same = (a: string, b: string, true_ = (f: string) => { try { return fs.realpathSync.native(f); } catch { return f; } }) => true_(a) === true_(b);

export interface Plan { origin: string; port: number; https: number; last: Installed | null }
/** Everything that must be true before anything is changed. Throws words a person can act on. `installed`: is the background service there? Without it the app was removed, so nothing here is its own any more. */
export async function check(data: string, app: string, installed: boolean, served: Served): Promise<Plan> {
  const own = JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')); const port = Number(own.port ?? 9140); const at = address(String(own.origin ?? ''));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('"port" must be a number from 1024 to 65535.');
  let last: Installed | null = null; if (installed) try { last = JSON.parse(fs.readFileSync(path.join(data, 'installed.json'), 'utf8')); } catch { /* the first install */ }
  if (last && !same(last.app, app) && fs.existsSync(path.join(last.app, 'server/index.ts'))) throw new Error(`The app is already installed from ${last.app}. Update it there, or remove it first with: npm run app:remove`);
  // The first install finds the port free. Later only a new port needs a look, because the old one is this app itself.
  if (last?.port !== port && !(await free(port))) throw new Error(`Port ${port} is already used on this computer. Pick another "port".`);
  const why = trouble(served, at.https, port, last); if (why) throw new Error(why);
  return { ...at, port, last };
}
