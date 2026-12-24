/** A Tailscale of the app's own, for Linux. The usual one lets only an administrator open an address, and Hermes in Telegram cannot type that password.
 *  This one runs as you, beside the usual one if there is one, and shows up in your tailnet as a device of its own. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from '../server/config.ts';
import type { Served } from './check.ts';
import { systemd, tailscaleUnit } from './service.ts';

export const DIR = path.join(DATA_DIR, 'tailscale'); const FROM = 'https://pkgs.tailscale.com/stable/';
export const own = () => process.platform === 'linux' && fs.existsSync(path.join(DIR, 'tailscale'));
const NO_SYSTEMD = 'The app\'s own Tailscale needs systemd, and this computer does not run it. Install Tailscale the usual way (https://tailscale.com/download), sign in, and let your user open addresses, once: sudo tailscale set --operator=$USER';
const unit = () => systemd(os.homedir(), 'hermes-pwa-tailscale.service', NO_SYSTEMD);
/** Tailscale's name for this kind of computer. */
export const arch = (a: string = process.arch) => ({ x64: 'amd64', arm64: 'arm64', arm: 'arm', ia32: '386', riscv64: 'riscv64' } as Record<string, string>)[a];
/** Letters, digits and dashes only, as a name on the tailnet must be. */
export const nameFor = (host: string) => `${host.split('.')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'computer'}-hermes`;

const get = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(180_000) }); if (!r.ok) throw new Error(`${url} answered ${r.status}.`); return r; };
/** Fetches Tailscale's own build and checks it against the fingerprint Tailscale publishes. True when there is something new to start. */
export async function fetchOwn(): Promise<boolean> {
  // Said before anything is here, because once it is, the usual one is no longer looked at.
  if (!own() && !fs.existsSync('/run/systemd/system')) throw new Error(NO_SYSTEMD);
  const list = await get(`${FROM}?mode=json`).then((r) => r.json()) as { Tarballs?: Record<string, string> }; const file = list.Tarballs?.[arch() ?? ''];
  if (!file || !/^tailscale_[\w.]+\.tgz$/.test(file)) throw new Error('Tailscale has no build for this computer.');
  const note = path.join(DIR, 'version'); if (own() && fs.existsSync(note) && fs.readFileSync(note, 'utf8') === file) return false;
  const [pack, sum] = await Promise.all([get(FROM + file).then((r) => r.arrayBuffer()), get(`${FROM}${file}.sha256`).then((r) => r.text())]); const body = Buffer.from(pack);
  if (createHash('sha256').update(body).digest('hex') !== sum.trim().split(/\s/)[0]) throw new Error('The Tailscale download was damaged. Nothing was installed. Try again.');
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); const tmp = fs.mkdtempSync(path.join(DIR, 'new-'));
  try {
    fs.writeFileSync(path.join(tmp, 'pack.tgz'), body); execFileSync('tar', ['xzf', 'pack.tgz', '--strip-components=1'], { cwd: tmp, stdio: ['ignore', 'ignore', 'pipe'] });
    // Renamed over the old one, which may be running. The command goes last, because it is what says that this is here.
    for (const f of ['tailscaled', 'tailscale']) fs.renameSync(path.join(tmp, f), path.join(DIR, f)); fs.writeFileSync(note, file);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return true;
}
/** Without a network device, Tailscale passes every port of this computer on to your other devices, also what listens only on 127.0.0.1, such as a database.
 *  A port with an entry of its own is not passed on, so every port but the app's gets one that leads nowhere. This covers TCP. Tailscale has no such entry for UDP. */
const NOWHERE = '127.0.0.1:1';
type Entries = Record<string, { TCPForward?: string }>;
const shutPort = (e?: { TCPForward?: string }) => e?.TCPForward === NOWHERE;
/** The same settings with every port shut except `open` and those that already serve something. */
export function shutAll(now: Served | null, open?: number): Served {
  const had = (now?.TCP ?? {}) as Entries; const TCP: Entries = {};
  for (let p = 1; p <= 65535; p++) { const e = had[p]; if (e && !shutPort(e)) TCP[p] = e; else if (p !== open) TCP[p] = { TCPForward: NOWHERE }; }
  return { ...now, TCP };
}
/** What is really served, without the shut ports. */
export const withoutShut = (now: Served | null): Served | null => now && { ...now, TCP: Object.fromEntries(Object.entries((now.TCP ?? {}) as Entries).filter(([, e]) => !shutPort(e))) };
const api = (method: string, body?: string, etag?: string) => new Promise<{ text: string; etag: string }>((ok, no) => {
  const r = http.request({ socketPath: path.join(DIR, 'tailscaled.sock'), path: '/localapi/v0/serve-config', method, timeout: 20_000, headers: { Host: 'local-tailscaled.sock', ...(etag ? { 'If-Match': etag } : {}) } }, (res) => {
    let text = ''; res.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => (res.statusCode === 200 ? ok({ text, etag: String(res.headers.etag ?? '') }) : no(new Error(`Tailscale could not shut the other ports of this computer, so nothing was opened. It said: ${text.trim().slice(0, 300)}`))));
  });
  r.on('timeout', () => r.destroy(new Error('Tailscale did not answer.'))); r.on('error', no); r.end(body);
});
/** Shuts every port but the app's, and only then lets your other devices in. Until this has worked, Tailscale refuses everything from outside. */
export async function letIn(open?: number): Promise<void> {
  const now = await api('GET'); const next = JSON.stringify(shutAll(JSON.parse(now.text), open)); if (next !== now.text) await api('POST', next, now.etag);
  execFileSync(path.join(DIR, 'tailscale'), [`--socket=${path.join(DIR, 'tailscaled.sock')}`, 'set', '--shields-up=false'], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 20_000 });
}
/** Starts it in the background, now and after a restart of the computer. `again`: also when it was set up before, because it is a new version or does not answer. */
export function startOwn(again: boolean): void {
  if (Buffer.byteLength(path.join(DIR, 'tailscaled.sock')) > 100) throw new Error(`The folder name ${DATA_DIR} is too long for Tailscale. Use a shorter HERMES_PWA_DATA.`);
  const u = unit(); const text = tailscaleUnit(DIR, u.root); const same = fs.existsSync(u.file) && fs.readFileSync(u.file, 'utf8') === text;
  if (same && !again) return;
  fs.mkdirSync(path.dirname(u.file), { recursive: true }); fs.writeFileSync(u.file, text); const note = u.start(); if (note) console.log(note);
}
/** Stops it and takes the service away. Its sign-in stays in the data folder, like the settings. */
export function stopOwn(): boolean { const u = unit(); if (!fs.existsSync(u.file)) return false; u.stop(); fs.rmSync(u.file, { force: true }); return true; }
