import type { Hono } from 'hono';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { HERMES_HOME } from './config.ts';
import { childEnv, WINDOWS } from './system.ts';
import type { Ctx, Env } from './ctx.ts';
import { hermesPython } from './voice.ts';
import type { VaultItem } from '../shared/types.ts';

/** Where Hermes' own code lives. Its vault sits under HERMES_HOME, which can be another place in tests. */
const AGENT = process.env.HERMES_AGENT_DIR || path.join(HERMES_HOME, 'hermes-agent');
const ID = /^vault_[0-9a-f]{12}$/;

/** Hermes' launcher names the Python it runs on, so an upgrade there is followed here. */
export function python(agent = AGENT): string {
  if (WINDOWS) { const own = hermesPython(); if (!own) throw new Error('no python'); return own; }
  const start = fs.readFileSync(path.join(agent, '.hermes', 'bin', 'hermes'), 'utf8').match(/^exec (?:'([^']+)'|"([^"]+)"|(\S+))/m); const bin = start?.[1] ?? start?.[2] ?? start?.[3];
  if (!bin || !/python[\d.]*$/.test(bin)) throw new Error('no python in the launcher'); return bin;
}
/** Values travel on stdin only: never in the command line, a file or a log. Hermes would otherwise finish an update of its own here, and be cut off halfway by the time limit. */
function vault(ask: object): Promise<any> {
  return new Promise((resolve, reject) => {
    const off = () => reject(new HttpError(503, 'The vault could not be opened on the computer', 'vault')); let bin: string; try { bin = python(); } catch { return off(); }
    const p = spawn(bin, ['-I', path.join(import.meta.dirname, 'vault.py'), AGENT], { cwd: AGENT, windowsHide: true, env: { ...childEnv(), HERMES_HOME, PYTHONDONTWRITEBYTECODE: '1', HERMES_DISABLE_LAZY_INSTALLS: '1' }, stdio: ['pipe', 'pipe', 'ignore'] });
    const out: Buffer[] = []; const late = setTimeout(() => p.kill('SIGKILL'), 40_000);
    p.on('error', () => { clearTimeout(late); off(); }); p.stdin.on('error', () => {}); p.stdout.on('data', (d) => out.push(d));
    p.on('close', () => { clearTimeout(late); try { const r = JSON.parse(Buffer.concat(out).toString()); r.error ? reject(new HttpError(r.status, r.error, 'vault')) : resolve(r); } catch { off(); } });
    p.stdin.end(JSON.stringify(ask));
  });
}
const FIELDS = ['label', 'site', 'username', 'password', 'code'] as const;
const taken = (b: any) => { const d = Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])); if (JSON.stringify(d).length > 20_000) throw new HttpError(413, 'That is too long to save', 'too_big'); return d; };
const known = (id: string) => { if (!ID.test(id)) throw new HttpError(404, 'That one is not in the vault any more', 'vault'); return id; };

export function register(app: Hono<Env>, ctx: Ctx) {
  app.get('/api/vault', async (c) => c.json(((await vault({ do: 'list' })).items as VaultItem[]).sort((a, b) => a.label.localeCompare(b.label))));
  app.post('/api/vault', async (c) => { const { item } = await vault({ ...taken(await body(c)), do: 'add' }); ctx.audit(c.var.device?.id ?? null, 'vault.add', item.id); return c.json(item, 201); });
  app.patch('/api/vault/:id', async (c) => { const id = known(c.req.param('id')); const { item } = await vault({ ...taken(await body(c)), id, do: 'edit' }); ctx.audit(c.var.device?.id ?? null, 'vault.edit', id); return c.json(item); });
  app.delete('/api/vault/:id', async (c) => { const id = known(c.req.param('id')); await vault({ id, do: 'remove' }); ctx.audit(c.var.device?.id ?? null, 'vault.remove', id); return c.json({ ok: true }); });
}
