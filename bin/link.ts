/** `npm run tailscale`, for Linux: gives the app a Tailscale of its own when the usual one is missing or asks for an administrator. Prints a link to sign in with. Run it again afterwards, or to update it.
 *  `npm run tailscale -- --other-account` signs the app's own one out first. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR } from '../server/config.ts';
import { fetchOwn, letIn, nameFor, own, startOwn } from './own.ts';
import { said } from './service.ts';
import { APPROVE, mayServe, serves, signIn, signOut, state } from './tailscale.ts';

const installed = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'installed.json'), 'utf8')) as { https?: number }; } catch { return null; } };
/** The address moves to the new name. Everything else in the settings stays. True when it moved. */
function moveTo(name: string): boolean {
  const file = path.join(DATA_DIR, 'config.json'); if (!fs.existsSync(file)) return false;
  const c = JSON.parse(fs.readFileSync(file, 'utf8')); let port = '8447'; try { const u = new URL(c.origin); if (u.hostname === name) return false; port = u.port; } catch { /* none yet */ }
  c.origin = `https://${name}${port ? `:${port}` : ''}`; fs.writeFileSync(file, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 }); console.log(`The app's address is now ${c.origin}`);
  if (installed()) console.log('The old address does not work any more. After the next step, open the new address on the phone, add the app to the Home Screen again, and sign in there');
  return true;
}
try {
  if (process.platform !== 'linux') { console.log('Only Linux needs this. On this computer, install Tailscale and sign in: https://tailscale.com/download'); process.exit(0); }
  // A usual Tailscale that lets this user open addresses is all the app needs, also when only its sign-in ran out.
  const usual = !own() && state() !== null && mayServe() === true;
  if (!usual) {
    const fresh = await fetchOwn(); startOwn(fresh || !state());
    for (let i = 0; i < 40 && !state(); i++) await new Promise((r) => setTimeout(r, 500));
    if (process.argv.includes('--other-account')) signOut();
  }
  const s = state()?.on ? state() : await signIn(nameFor(os.hostname()));
  if (!s) throw new Error('Tailscale did not start. Look at: journalctl --user -u hermes-pwa-tailscale');
  if (s.on) {
    if (usual && process.argv.includes('--other-account')) console.log(`Nothing was signed out: the app uses the usual Tailscale of this computer${s.login ? `, signed in as ${s.login}` : ''}. On the phone, sign in to Tailscale with that account instead.`);
    if (!usual) await letIn(); const before = installed()?.https; const moved = moveTo(s.name); console.log(`Tailscale is ready: this computer is ${s.name}`);
    // Another account, or the same one after signing out, starts without the app's address.
    if (before && (moved || !serves(before))) console.log('Now run: npm run app:install');
    process.exit(0);
  }
  if (s.approve) { console.log(APPROVE); process.exit(0); }
  if (!s.link) throw new Error('Tailscale gave no sign-in link. Is this computer on the internet? Run this again.');
  console.log(`Open this link in Safari or Chrome and sign in with the same Tailscale account as on the phone:\n\n  ${s.link}\n\nThen run this again: npm run tailscale`);
} catch (e) { console.error(said(e)); process.exit(1); }
