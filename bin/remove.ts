/** `npm run app:remove`: stops the app and closes its address. Hermes, your chats, your settings and this folder stay. */
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../server/config.ts';
import { trouble, type Installed } from './check.ts';
import { said, service } from './service.ts';
import { serve, served, tailscale } from './tailscale.ts';

try {
  const svc = service(); const note = path.join(DATA_DIR, 'installed.json');
  let last: Installed | null = null; try { last = JSON.parse(fs.readFileSync(note, 'utf8')); } catch { /* never installed, or removed before */ }
  const app = path.join(import.meta.dirname, '..');
  if (!last && !fs.existsSync(svc.file)) { console.log('The app is not installed.'); process.exit(0); }
  // The address goes first and only when it is still ours: something else may use that port by now.
  if (last) {
    const now = served();
    if (now?.Web && Object.keys(now.Web).some((k) => k.endsWith(`:${last.https}`)) && !trouble(now, last.https, last.port, last)) await serve(last.https, 'off');
    else if (!now) console.log(`Tailscale did not answer. When it is on, run: "${tailscale() ?? 'tailscale'}" serve --https=${last.https} off`);
  }
  svc.stop(last?.app ?? app); fs.rmSync(svc.file, { force: true }); fs.rmSync(note, { force: true });
  console.log(`Removed. Your settings and copies of files are still in ${DATA_DIR}. Delete that folder yourself if you do not want them.`);
} catch (e) { console.error(said(e)); process.exit(1); }
