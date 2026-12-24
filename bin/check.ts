/** What install.sh asks before it changes anything: is the config usable, and are both ports free or already this app's? Changes nothing itself.
 *  Prints "<port> <https port> <address>", or says what is wrong and stops. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The parts of `tailscale serve status --json` this needs. */
export interface Served { Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>; TCP?: Record<string, unknown>; AllowFunnel?: Record<string, boolean> }
export interface Installed { app: string; port: number; https: number }

/** Reads the address the way the app does. Throws words a person can act on. */
export function address(origin: string): { origin: string; https: number } {
  const clean = origin.trim().replace(/\/+$/, '');
  if (!clean) throw new Error('No address yet. Turn Tailscale on, then run: npm run setup');
  let u: URL; try { u = new URL(clean); } catch { throw new Error('"origin" is not an address. It should look like https://your-mac.your-tailnet.ts.net:8447'); }
  if (/:443$/.test(clean)) throw new Error('Leave ":443" out of "origin": it is what an address without a port already means.');
  if (u.protocol !== 'https:' || u.origin !== clean) throw new Error('"origin" must be https, in small letters, with nothing after the port, such as https://your-mac.your-tailnet.ts.net:8447');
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

if (import.meta.main) {
  const [data, app, tailscale, plist] = process.argv.slice(2); const file = path.join(data, 'config.json');
  const stop = (why: string): never => { console.error(`${why}\n(Settings: ${file})`); process.exit(1); };
  const run = (bin: string, args: string[]) => { try { return execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }); } catch { return ''; } };
  try {
    const own = JSON.parse(fs.readFileSync(file, 'utf8')); const port = Number(own.port ?? 9140); const at = address(String(own.origin ?? ''));
    if (!Number.isInteger(port) || port < 1024 || port > 65535) stop('"port" must be a number from 1024 to 65535.');
    let last: Installed | null = null; try { last = JSON.parse(fs.readFileSync(path.join(data, 'installed.json'), 'utf8')); } catch { /* the first install */ }
    // Without its background service the app was removed, so nothing here is its own any more.
    if (!fs.existsSync(plist)) last = null;
    if (last && last.app !== app && fs.existsSync(path.join(last.app, 'server/index.ts'))) stop(`The app is already installed from ${last.app}. Update it there, or remove it first (see README).`);
    // The first install finds the port free. Later only a new port needs a look, because the old one is this app itself.
    if (last?.port !== port && run('/usr/sbin/lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])) stop(`Port ${port} is already used on this Mac. Pick another "port".`);
    const status = run(tailscale, ['serve', 'status', '--json']); if (!status.trim()) stop('Tailscale did not answer. Open it, sign in, then run this again.');
    const why = trouble(JSON.parse(status) ?? {}, at.https, port, last); if (why) stop(why);
    if (last && last.https !== at.https) console.error(`Note: the old address on port ${last.https} stays open until you run: tailscale serve --https=${last.https} off`);
    console.log(port, at.https, at.origin);
  } catch (e) { stop((e as Error).message); }
}
