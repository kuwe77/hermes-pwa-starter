/** `npm run app:remove`: stops the app and closes its address. Hermes, your chats, your settings and this folder stay. */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../server/config.ts';
import { trouble, type Installed } from './check.ts';
import { said, service } from './service.ts';
import { own, stopOwn } from './own.ts';
import { hostname, serve, served, typed } from './tailscale.ts';

try {
  const svc = service(); const note = path.join(DATA_DIR, 'installed.json');
  let last: Installed | null = null; try { last = JSON.parse(fs.readFileSync(note, 'utf8')); } catch { /* never installed, or removed before */ }
  const app = path.join(import.meta.dirname, '..');
  const forget = () => { const name = hostname(); if (process.platform !== 'linux' || !stopOwn()) return false; console.log(`The app's own Tailscale is stopped. To forget this device, remove ${name || 'it'} in Tailscale's admin page: https://login.tailscale.com/admin/machines`); return true; };
  if (!last && !fs.existsSync(svc.file)) { if (!forget()) console.log('The app is not installed.'); process.exit(0); }
  // The address goes first and only when it is still ours: something else may use that port by now.
  if (last) {
    // The rest is removed either way. An address without the app behind it opens nothing.
    const later = () => { if (!own()) console.log(`Tailscale could not close the address now. When it is on and signed in, run: ${typed(`serve --https=${last.https} off`)}`); };
    const now = served();
    if (now?.Web && Object.keys(now.Web).some((k) => k.endsWith(`:${last.https}`)) && !trouble(now, last.https, last.port, last)) await serve(last.https, 'off').catch(later);
    else if (!now) later();
  }
  svc.stop(last?.app ?? app); fs.rmSync(svc.file, { force: true }); fs.rmSync(note, { force: true });
  forget();
  console.log(`Removed. Your settings and copies of files are still in ${DATA_DIR}. Delete that folder yourself if you do not want them.`);
} catch (e) { console.error(said(e)); process.exit(1); }
