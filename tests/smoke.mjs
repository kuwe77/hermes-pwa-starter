/** Installs the app for real, signs in with a code, and removes it again. Only for a throwaway computer such as GitHub's: it uses the real background service and the real data folder.
 *  Tailscale is a stand-in: a copy of Node.js under that name, which answers from the script below. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const data = path.join(os.homedir(), '.hermes-pwa'); const win = process.platform === 'win32';
if (process.env.CI !== 'true' || fs.existsSync(data)) { console.error('This is only for a throwaway computer without the app on it.'); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa smoke ')); const state = path.join(tmp, 'serve.json'); const fake = path.join(tmp, 'fake.cjs');
// A second name for Node.js where that works, because a copy takes over 100 MB, and /tmp is often memory.
const twin = path.join(tmp, win ? 'tailscale.exe' : 'tailscale'); try { fs.linkSync(process.execPath, twin); } catch { fs.copyFileSync(process.execPath, twin); }
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* still in use on Windows */ } });
fs.writeFileSync(fake, `const p=require('node:path'),fs=require('node:fs');if(/^tailscale/i.test(p.basename(process.execPath))){const a=process.argv.slice(1).map((x,i)=>i?x:p.basename(x));const f=${JSON.stringify(state)};
if(a[0]==='status')console.log('{"Self":{"DNSName":"box.tail0000.ts.net.","UserID":7},"User":{"7":{"LoginName":"sam@example.com"}}}');else if(a[1]==='status')console.log(fs.existsSync(f)?fs.readFileSync(f,'utf8'):'{}');else if(a.at(-1)==='off')fs.rmSync(f);
else{const n=a[2].split('=')[1];fs.writeFileSync(f,JSON.stringify({TCP:{[n]:{HTTPS:true}},Web:{['box.tail0000.ts.net:'+n]:{Handlers:{'/':{Proxy:a[3]}}}}}))}process.exit(0)}`);
fs.mkdirSync(path.join(win ? path.join(process.env.LOCALAPPDATA, 'hermes') : path.join(os.homedir(), '.hermes')), { recursive: true });
const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
const env = { ...process.env, [key]: `${tmp}${path.delimiter}${process.env[key]}`, NODE_OPTIONS: `--require=${JSON.stringify(fake.replaceAll('\\', '/'))}` };
const npm = process.env.npm_execpath; // Started with `npm run smoke`, so this is npm itself on every system.
const run = (what) => { const out = execFileSync(process.execPath, [npm, 'run', '--silent', { install: 'app:install', remove: 'app:remove' }[what] ?? what], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'inherit'], timeout: 180_000 }); console.log(`--- ${what}\n${what === 'pair' ? '(a code)' : out}`); return out; };
// A new connection each time: a kept one belongs to the app from before the update.
const ask = (method, p, headers = {}, body = '') => new Promise((ok) => { const q = http.request({ host: '127.0.0.1', port: 9140, path: p, method, agent: false, headers: { host: 'localhost:9140', ...headers } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }); q.on('error', () => ok(0)); q.end(body); });
const get = (p) => ask('GET', p);
const must = (ok, what) => { if (!ok) { try { console.error(fs.readFileSync(path.join(data, 'logs/app.log'), 'utf8')); } catch { /* no log */ } throw new Error(what); } console.log(`ok  ${what}`); };
const signIn = async () => { const code = /Code\s+(\S+)/.exec(run('pair'))[1]; return ask('POST', '/api/auth/pair', { origin: 'http://localhost:9140', 'content-type': 'application/json' }, JSON.stringify({ code })); };

run('setup'); run('install');
must(await get('/api/auth/state') === 200, 'the app runs'); must(await get('/') === 200, 'its page opens'); must(JSON.parse(fs.readFileSync(state, 'utf8')).Web['box.tail0000.ts.net:8447'], 'its address is open');
must(await signIn() === 200, 'a code signs in');
const tap = (who) => ask('POST', '/api/auth/tailscale', { host: 'box.tail0000.ts.net:8447', origin: 'https://box.tail0000.ts.net:8447', 'content-type': 'application/json', 'tailscale-user-login': who }, '{}');
must(await tap('sam@example.com') === 200, 'the same Tailscale account signs in with one tap'); must(await tap('eve@example.com') === 403, 'another account does not');
// As if an update changed a dependency: it has to stop the app, fetch everything again and come back.
fs.rmSync('node_modules/.package-lock.json'); run('install'); must(fs.existsSync('node_modules/.package-lock.json'), 'it fetched them again'); must(await get('/api/auth/state') === 200, 'it runs again after an update'); must(await signIn() === 200, 'and a code still signs in');
run('remove'); await new Promise((r) => setTimeout(r, 5000)); must(await get('/api/auth/state') === 0, 'it stays off after it is removed'); must(!fs.existsSync(state), 'its address is closed');
