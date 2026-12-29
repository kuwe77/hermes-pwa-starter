import net from 'node:net';
import path from 'node:path';
import { HERMES_HOME } from '../config.ts';
import { gatewayAddress } from '../system.ts';

type Reply = { ok: boolean; result?: any; error?: string };

/** One JSON line to the gateway's owner-only control socket, the same door Hermes' own CLI uses. */
export function control(verb: string, params?: Record<string, unknown>, timeout = 8000, home = HERMES_HOME): Promise<any> {
  return new Promise((resolve, reject) => {
    const s = net.connect(gatewayAddress(home));
    let buf = '';
    s.setTimeout(timeout, () => { s.destroy(); reject(new Error('Hermes did not answer')); });
    s.on('connect', () => s.write(JSON.stringify({ protocol: 1, id: 1, verb, ...(params ? { params } : {}) }) + '\n'));
    s.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) return;
      s.destroy(); // On Windows the gateway keeps its end open until this one is closed.
      try {
        const r = JSON.parse(buf.slice(0, i)) as Reply;
        r.ok ? resolve(r.result) : reject(new Error(r.error || 'refused'));
      } catch (e) { reject(e as Error); }
    });
    s.on('error', reject);
  });
}

/** Hermes answers `pending` after 5 s and keeps working; following it reads the real outcome. */
export async function lifecycle(ctl: typeof control, verb: 'serve-profile' | 'unserve-profile', name: string) {
  let r = await ctl(verb, { name });
  for (const end = Date.now() + 30_000; r?.pending && r.follow && !r.error && Date.now() < end;) r = await ctl(verb, { name, follow: true });
  return r;
}
/** Names Hermes is serving now, the main one as `default`. */
export const served = (id: any) => new Set<string>((id.served_profiles ?? []).map((p: any) => (typeof p === 'string' ? p : p.profile_id === id.hermes_home ? 'default' : path.basename(p.profile_id ?? p.home ?? ''))));

/** `bot`: a line to that bot instead of the main one. One gateway speaks for every bot, with or without Telegram. `every`: a line that may speak for all of them at once, which groups need. */
export async function ticket(bot?: string, every = false): Promise<{ url: string; protocols: string[]; codeSha: string }> {
  let id = await control('identify').catch((e) => { if (!bot) throw e; return null; }); let door = HERMES_HOME; const home = bot ? path.join(HERMES_HOME, 'profiles', bot) : null;
  if (home && !(id && served(id).has(bot!))) {
    // It may have a gateway of its own. If not, the main one takes it in, so there is nothing to set up.
    const own = await control('identify', undefined, 8000, home).catch(() => null);
    if (own) { id = own; door = home; } else { if (!id) throw new Error('Hermes is not running'); const r = await lifecycle(control, 'serve-profile', bot!); if (r?.error) throw new Error(String(r.error)); id = await control('identify'); }
  }
  const t = await control('session-ticket', { profile_id: home ?? id.hermes_home, instance_id: id.instance_id, purpose: 'interactive', ...(every ? { scope: 'host' } : {}) }, 8000, door);
  return { url: String(id.api_origin).replace(/^http/, 'ws') + '/api/ws', protocols: ['hermes-gateway-v1', 'hermes-gateway-ticket.' + t.ticket], codeSha: String(id.code_sha || '') };
}
