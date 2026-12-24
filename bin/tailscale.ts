import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import { program } from '../server/system.ts';
import type { Served } from './check.ts';

/** The Tailscale command, wherever its installer put it. */
export const tailscale = () => program('tailscale', ['/Applications/Tailscale.app/Contents/MacOS', '/snap/bin', 'C:\\Program Files\\Tailscale']) ?? (process.platform === 'darwin' ? program('Tailscale', ['/Applications/Tailscale.app/Contents/MacOS']) : null);
const ask = (args: string[]) => { const bin = tailscale(); if (!bin) return null; try { return JSON.parse(execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, windowsHide: true })); } catch { return null; } };
/** This computer's own name on the tailnet, or nothing when Tailscale is off. */
export const hostname = () => String(ask(['status', '--json'])?.Self?.DNSName ?? '').replace(/\.$/, '');
/** What Tailscale already hands out from this computer, or null when it does not answer. */
export const served = () => ask(['serve', 'status', '--json']) as Served | null;

/** Your own tailnet only. Never Funnel: whoever gets in can talk to your assistant. */
export function serve(https: number, to: string): Promise<void> {
  return new Promise((ok, no) => {
    const p = spawn(tailscale()!, ['serve', ...(to === 'off' ? [] : ['--bg']), `--https=${https}`, to], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = ''; for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { out += d; });
    // When HTTPS is off for the tailnet it prints a link and waits for a person, for ever.
    const late = setTimeout(() => p.kill(), 60_000);
    p.on('error', (e) => { clearTimeout(late); no(e); });
    p.on('close', (code) => { clearTimeout(late); if (code === 0) return ok(); no(new Error(refusal(out))); });
  });
}
export function refusal(out: string, platform = process.platform): string {
  const words = out.trim().slice(0, 600);
  if (platform === 'linux' && /denied|operator|sudo/i.test(words)) return `Tailscale only lets an administrator open an address. Allow your own user once, then run this again:\n  sudo tailscale set --operator=${os.userInfo().username}`;
  return `Tailscale could not open the address.${words ? ` It said: ${words}` : ''}\nIn its admin page, under DNS, turn on MagicDNS and HTTPS Certificates. Then run this again.`;
}
