import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { program } from '../server/system.ts';
import { DIR, own, withoutShut } from './own.ts';
import type { Served } from './check.ts';

/** The Tailscale command: the app's own where it has one, else wherever its installer put it. */
export const tailscale = () => (own() ? path.join(DIR, 'tailscale') : usual());
const usual = () => program('tailscale', ['/Applications/Tailscale.app/Contents/MacOS', '/snap/bin', 'C:\\Program Files\\Tailscale']) ?? (process.platform === 'darwin' ? program('Tailscale', ['/Applications/Tailscale.app/Contents/MacOS']) : null);
const flags = () => (own() ? [`--socket=${path.join(DIR, 'tailscaled.sock')}`] : []);
/** The same command, for a person to type. */
export const typed = (args: string) => [`"${tailscale() ?? 'tailscale'}"`, ...flags().map((f) => `"${f}"`), args].join(' ');
const ask = (args: string[]) => { const bin = tailscale(); if (!bin) return null; try { return JSON.parse(execFileSync(bin, [...flags(), ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true })); } catch { return null; } };
interface State { on: boolean; name: string; link: string; approve: boolean; /** The account it is signed in to. Empty for a tagged computer, which belongs to nobody. */ login: string; /** False: it runs without a network device. */ tun: boolean }
/** Reads the account out of `tailscale status --json`. */
export const account = (s: any): string => (s?.Self?.Tags?.length ? '' : String(s?.User?.[String(s?.Self?.UserID)]?.LoginName ?? ''));
/** Is it signed in, under which name, and if not, the link that signs it in. Null when Tailscale does not answer. */
export const state = (): State | null => { const s = ask(['status', '--json']); return s && { on: (s.BackendState ?? 'Running') === 'Running', name: String(s.Self?.DNSName ?? '').replace(/\.$/, ''), link: String(s.AuthURL ?? ''), approve: s.BackendState === 'NeedsMachineAuth', login: account(s), tun: s.TUN !== false }; };
/** The account that may sign in with one tap. Without a network device Tailscale lets your other devices reach the app's own port, past Serve, so anyone there could write any name. The app's own Tailscale has that port shut (own.ts). */
export const trusted = (s: Pick<State, 'login' | 'tun'> | null, shut: boolean) => (s && (shut || s.tun) ? s.login : '');
/** This computer's own name on the tailnet, or nothing when Tailscale is off. */
export const hostname = () => { const s = state(); return s?.on ? s.name : ''; };
/** Linux: may this user open an address with the usual Tailscale? Null when it does not say. */
export function mayServe(): boolean | null {
  if (process.platform !== 'linux' || own() || process.getuid?.() === 0) return true;
  const p = ask(['debug', 'prefs']); return p ? p.OperatorUser === os.userInfo().username : null;
}
/** Is something served on this port of the address? */
export const serves = (https: number) => Object.keys(served()?.Web ?? {}).some((k) => k.endsWith(`:${https}`));
/** Asks for a sign-in link. The app's own Tailscale stays shut to other devices until letIn(). The usual one keeps all its settings. The link stays good after this ends, and Tailscale connects by itself once somebody has used it. */
export async function signIn(name: string): Promise<State | null> {
  // A link that already waits is the only one that counts, and "up" would replace it, so then Tailscale is only asked to log in: it keeps a good link and replaces one that is a week old and no longer works.
  const old = state()?.link; const login = ['debug', 'localapi', 'POST', 'login-interactive'];
  if (old && own()) execFileSync(tailscale()!, [...flags(), 'set', '--shields-up'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 20_000 });
  const how = old ? login : own() ? ['up', `--hostname=${name}`, '--accept-dns=false', '--shields-up'] : ask(['status', '--json'])?.BackendState === 'Stopped' ? ['up'] : login;
  const p = spawn(tailscale()!, [...flags(), ...how], { stdio: 'ignore', windowsHide: true }); p.on('error', () => {});
  let s = state(); for (let i = 0; i < 60 && !s?.on && !s?.approve && (!s?.link || (s.link === old && i < 12)); i++) { await new Promise((r) => setTimeout(r, 500)); s = state(); }
  p.kill(); return s;
}
/** Forgets the account, so another one can sign in. */
export const signOut = () => { execFileSync(tailscale()!, [...flags(), 'logout'], { stdio: 'ignore', timeout: 30_000 }); };
/** What Tailscale already hands out from this computer, or null when it does not answer. */
export const served = () => withoutShut(ask(['serve', 'status', '--json']));

/** Your own tailnet only. Never Funnel: whoever gets in can talk to your assistant. */
export function serve(https: number, to: string): Promise<void> {
  return new Promise((ok, no) => {
    const p = spawn(tailscale()!, [...flags(), 'serve', ...(to === 'off' ? [] : ['--bg']), `--https=${https}`, to], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = ''; for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { out += d; });
    // When HTTPS is off for the tailnet it prints a link and waits for a person, for ever.
    const late = setTimeout(() => p.kill(), 60_000);
    p.on('error', (e) => { clearTimeout(late); no(e); });
    p.on('close', (code) => { clearTimeout(late); // It can also end well without opening anything, when it only had a link to show.
      if (code === 0 && (to === 'off' || serves(https))) return ok(); no(new Error(refusal(out))); });
  });
}
export const NO_ADMIN = 'The Tailscale on this computer only lets an administrator open an address. No administrator is needed for the app\'s own Tailscale. Run: npm run tailscale';
export const APPROVE = 'Your Tailscale account wants to approve each new device. Open this link on your phone and approve this computer:\n\n  https://login.tailscale.com/admin/machines\n\nThen run this again.';
export const signedOut = (platform = process.platform) => `Tailscale is not signed in on this computer. ${platform === 'linux' ? 'Run: npm run tailscale' : 'Open Tailscale, sign in, then run this again.'}`;
export function refusal(out: string, platform = process.platform): string {
  const words = out.trim().slice(0, 600);
  if (platform === 'linux' && /denied|operator|sudo/i.test(words)) return NO_ADMIN;
  if (/not yet approved/i.test(words)) return APPROVE;
  if (/logged out|log in at|is stopped/i.test(words)) return signedOut(platform);
  const link = /https:\/\/login\.tailscale\.com\/\S+/.exec(words)?.[0];
  if (link) return `HTTPS has to be turned on once for your Tailscale account. Open this link on your phone and turn it on:\n\n  ${link}\n\nThen run this again.`;
  return `Tailscale could not open the address.${words ? ` It said: ${words}` : ''}\nIn its admin page, under DNS, turn on MagicDNS and HTTPS Certificates. Then run this again.`;
}
