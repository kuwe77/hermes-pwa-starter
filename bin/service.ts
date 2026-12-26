/** Keeps the app running in the background: launchd on macOS, systemd on Linux, the Startup folder on Windows. No administrator rights are used. */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface About { app: string; node: string; log: string; /** Settings of this computer the app has to know as well, such as HERMES_HOME. */ env: Record<string, string> }
export interface Service { file: string; text(a: About): string | Buffer; start(a: About): string | void; stop(app: string): void; /** Stops it for a moment. Were the computer to go off now, it would still start the app when it is back. */ pause(app: string): void }
/** Can this computer keep the app running by itself? A Linux without systemd cannot. */
export const keeps = (platform = process.platform) => platform !== 'linux' || fs.existsSync('/run/systemd/system');

const LABEL = 'local.hermes-pwa';
const run = (bin: string, args: string[], env: Record<string, string> = {}) => execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, windowsHide: true, env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toUpperCase() !== 'PSMODULEPATH')), ...env } }); // Windows' own PowerShell cannot use the modules of a newer one that started us.
const quiet = (f: () => unknown) => { try { f(); return true; } catch { return false; } };
const wait = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** A background service starts with a short PATH, and the app looks for ffmpeg and Hermes' own tools on it. */
const PATHS = (node: string, home: string) => [path.posix.dirname(node), `${home}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');

// ---- macOS -----------------------------------------------------------------
const xml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function plist({ app, node, log, env }: About, home: string): string {
  const all = Object.entries({ PATH: PATHS(node, home), ...env }).map(([k, v]) => `<key>${k}</key><string>${xml(v)}</string>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${xml(node)}</string><string>${xml(`${app}/server/index.ts`)}</string></array>
  <key>WorkingDirectory</key><string>${xml(app)}</string>
  <key>EnvironmentVariables</key><dict>${all}</dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>5</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(log)}</string><key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`;
}
function mac(home: string): Service {
  const file = path.join(home, 'Library/LaunchAgents', `${LABEL}.plist`); const me = `gui/${process.getuid?.()}`;
  const stop = () => { quiet(() => run('launchctl', ['bootout', `${me}/${LABEL}`])); };
  return {
    file, text: (a) => plist(a, home), stop, pause: stop,
    // The old one takes a moment to leave, and until then launchd refuses the new one.
    start: () => { let why = ''; for (let i = 0; i < 5; i++) { wait(1000); try { run('launchctl', ['bootstrap', me, file]); return; } catch (e) { why = said(e); } } throw new Error(`macOS did not start the app: ${why}`); },
  };
}

// ---- Linux -----------------------------------------------------------------
/** systemd reads % and $ in these lines as its own. */
const word = (s: string) => `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`;
export function unit({ app, node, log, env }: About, home: string, root: boolean): string {
  const all = Object.entries({ ...(root ? { HOME: home } : {}), PATH: PATHS(node, home), ...env }).map(([k, v]) => `Environment=${word(`${k}=${v}`)}`).join('\n');
  return `[Unit]
Description=Hermes PWA
After=network-online.target
StartLimitIntervalSec=0

[Service]
WorkingDirectory=${app.replaceAll('%', '%%')}
ExecStart=${word(node).replaceAll('$', '$$$$')} ${word(`${app}/server/index.ts`).replaceAll('$', '$$$$')}
${all}
Restart=always
RestartSec=5
StandardOutput=append:${log.replaceAll('%', '%%')}
StandardError=inherit

[Install]
WantedBy=${root ? 'multi-user.target' : 'default.target'}
`;
}
/** The app's own Tailscale (bin/own.ts). It needs no network device of its own, so no administrator. */
export function tailscaleUnit(dir: string, root = false): string {
  const at = (f: string) => word(path.posix.join(dir, f)).replaceAll('$', '$$$$');
  return `[Unit]
Description=Tailscale for Hermes PWA
After=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=${at('tailscaled')} --tun=userspace-networking --port=0 ${word(`--statedir=${dir}/state`).replaceAll('$', '$$$$')} ${word(`--socket=${dir}/tailscaled.sock`).replaceAll('$', '$$$$')}
Restart=always
RestartSec=5

[Install]
WantedBy=${root ? 'multi-user.target' : 'default.target'}
`;
}
/** One background service of systemd: of this person, or of the whole computer when this is root. */
export function systemd(home: string, name: string, without: string) {
  const uid = process.getuid?.() ?? 1000; const root = uid === 0;
  const file = root ? `/etc/systemd/system/${name}` : path.join(home, '.config/systemd/user', name);
  // Over SSH, or when Hermes runs this itself, these two are often missing, and without them systemctl finds nobody to talk to.
  const at = `/run/user/${uid}`; const env: Record<string, string> = root ? {} : { XDG_RUNTIME_DIR: at, DBUS_SESSION_BUS_ADDRESS: `unix:path=${at}/bus` };
  const ctl = (...args: string[]) => run('systemctl', [...(root ? [] : ['--user']), ...args], env);
  return {
    file, root, stop: () => { quiet(() => ctl('disable', '--now', name)); }, pause: () => { quiet(() => ctl('stop', name)); },
    start: () => {
      // Lets it run while nobody is signed in to the computer, such as after a restart.
      const stays = root || quiet(() => run('loginctl', ['enable-linger', os.userInfo().username]));
      if (stays && !root) for (let i = 0; i < 20 && !fs.existsSync(`${at}/bus`); i++) wait(250);
      try { ctl('daemon-reload'); ctl('enable', name); ctl('restart', name); } catch (e) { throw new Error(`systemd did not start it: ${said(e)}\n${!root && fs.existsSync('/run/systemd/system') && !fs.existsSync(`${at}/bus`) ? 'Your user has no systemd session here. On Debian or Ubuntu, run "sudo apt install dbus-user-session", restart the computer, and install again.' : without}`); }
      if (!stays) return `The app stops when you sign out of this computer. To keep it running: sudo loginctl enable-linger ${os.userInfo().username}`;
    },
  };
}
function linux(home: string): Service {
  const s = systemd(home, 'hermes-pwa.service', 'If this computer has no systemd, keep "npm start" running with what it does have. The address is already open.');
  return { file: s.file, text: (a) => unit(a, home, s.root), start: () => s.start(), stop: () => s.stop(), pause: () => s.pause() };
}

// ---- Windows ---------------------------------------------------------------
const vb = (s: string) => `"${s.replaceAll('"', '""')}"`;
export function script({ app, node, log, env }: About): string {
  return ['\' Hermes PWA: keeps the app running, without a window. Deleting this file ends it at the next restart.', 'Option Explicit', 'Dim sh, fso', 'Set sh = CreateObject("WScript.Shell")', 'Set fso = CreateObject("Scripting.FileSystemObject")',
    ...Object.entries(env).map(([k, v]) => `sh.Environment("PROCESS").Item(${vb(k)}) = ${vb(v)}`),
    `sh.CurrentDirectory = ${vb(app)}`, 'Do While fso.FileExists(WScript.ScriptFullName)',
    `  sh.Run ${vb(`cmd /d /s /c ""${node}" "${path.win32.join(app, 'server', 'index.ts')}" >> "${log}" 2>&1"`)}, 0, True`, '  WScript.Sleep 3000', 'Loop', ''].join('\r\n');
}
function windows(home: string): Service {
  const file = path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'hermes-pwa.vbs');
  const shell = (cmd: string, env: Record<string, string>) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], env);
  // The keeper first, or it would start the app again. Both are found by the full path of our own files.
  const stop = (app: string) => { try { shell("$ErrorActionPreference = 'Stop'; foreach ($w in @(@('wscript.exe',$env:HPWA_KEEPER),@('node.exe',$env:HPWA_APP))) { Get-CimInstance Win32_Process -Filter \"Name='$($w[0])'\" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLower().Contains($w[1].ToLower()) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }; exit 0", { HPWA_KEEPER: file, HPWA_APP: path.join(app, 'server', 'index.ts') }); } catch (e) { throw new Error(`Windows did not stop the app: ${said(e)}`); } };
  return {
    file, stop, pause: stop, text: (a) => Buffer.from(`\ufeff${script(a)}`, 'utf16le'),
    // Started by Windows itself, so it does not end with the window, or the Hermes command, that ran the installer.
    start: () => { try { shell("$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'wscript.exe \"' + $env:HPWA_KEEPER + '\"' }; if ($r.ReturnValue -ne 0) { throw \"code $($r.ReturnValue)\" }", { HPWA_KEEPER: file }); } catch (e) { throw new Error(`Windows did not start the app: ${said(e)}`); } },
  };
}

/** Starts a command that goes on while the app is stopped, such as its own update. What the app starts itself ends with it under systemd, so there it gets a unit of its own. */
export function apart(node: string, args: string[], cwd: string, env: Record<string, string>, platform = process.platform, go = run) {
  if (platform !== 'linux') { const p = spawn(node, args, { cwd, env, detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', (e) => console.error('[update]', e.message)); p.unref(); return; }
  const uid = process.getuid?.() ?? 1000; const at = `/run/user/${uid}`; const me: Record<string, string> = uid ? { XDG_RUNTIME_DIR: at, DBUS_SESSION_BUS_ADDRESS: `unix:path=${at}/bus` } : {};
  // systemd puts variables in place of $ in a command.
  go('systemd-run', [...(uid ? ['--user'] : []), '--collect', '--quiet', '--unit=hermes-pwa-update', `--working-directory=${cwd}`, ...Object.entries({ ...env, ...me }).map(([k, v]) => `--setenv=${k}=${v}`), '--', ...[node, ...args].map((x) => x.replaceAll('$', '$$$$'))], me);
}

export const said = (e: unknown) => String((e as { stderr?: string }).stderr || (e as Error).message).trim().slice(0, 600);
export function service(platform = process.platform, home = os.homedir()): Service {
  if (platform === 'darwin') return mac(home); if (platform === 'linux') return linux(home); if (platform === 'win32') return windows(home);
  throw new Error('This installer knows Linux, macOS and Windows. Elsewhere, run "npm run build", then keep "npm start" running with what your system has.');
}
