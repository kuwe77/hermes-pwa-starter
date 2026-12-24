import net from 'node:net';
import { HERMES_HOME } from '../config.ts';
import { gatewayAddress } from '../system.ts';

type Reply = { ok: boolean; result?: any; error?: string };

/** One JSON line to the gateway's owner-only control socket, the same door Hermes' own CLI uses. */
export function control(verb: string, params?: Record<string, unknown>, timeout = 8000): Promise<any> {
  return new Promise((resolve, reject) => {
    const s = net.connect(gatewayAddress(HERMES_HOME));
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

export async function ticket(): Promise<{ url: string; protocols: string[]; codeSha: string }> {
  const id = await control('identify');
  const t = await control('session-ticket', { profile_id: id.hermes_home, instance_id: id.instance_id, purpose: 'interactive' });
  return { url: String(id.api_origin).replace(/^http/, 'ws') + '/api/ws', protocols: ['hermes-gateway-v1', 'hermes-gateway-ticket.' + t.ticket], codeSha: String(id.code_sha || '') };
}
