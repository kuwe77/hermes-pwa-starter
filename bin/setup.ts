/** Writes config.json in the data folder from what is already on this computer. Safe to run again: anything you filled in stays.
 *  Reads session names in Hermes' own database (never a message, a key or a password) and the Tailscale name of this computer. */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, HERMES_HOME } from '../server/config.ts';
import { hostname } from './tailscale.ts';

const HTTPS_PORT = 8447;
const file = path.join(DATA_DIR, 'config.json');
const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};

const tailnet = () => { const name = hostname(); return name ? `https://${name}:${HTTPS_PORT}` : ''; };
/** The direct chat and the group you use most, read from the session keys: agent:main:telegram:dm:<id> and agent:main:telegram:group:<id>:<topic>. */
function telegram(): { userId: string; groupId: string } {
  const out = { userId: '', groupId: '' }; const db = path.join(HERMES_HOME, 'state.db');
  if (!fs.existsSync(db)) return out;
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    const n = { dm: new Map<string, number>(), group: new Map<string, number>() };
    for (const { k } of h.prepare("SELECT session_key k FROM sessions WHERE session_key LIKE 'agent:main:telegram:%'").all() as { k: string }[]) {
      const m = /^agent:main:telegram:(dm|group):(-?\d+)/.exec(k); if (m) { const l = n[m[1] as 'dm' | 'group']; l.set(m[2], (l.get(m[2]) ?? 0) + 1); }
    }
    const most = (l: Map<string, number>) => [...l].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    // This id decides who gets the address and a sign-in code, so it is never a guess between two people.
    people = n.dm.size; return { userId: n.dm.size === 1 ? most(n.dm) : '', groupId: most(n.group) };
  } catch { return out; } finally { h.close(); }
}
let people = 0; const tg = telegram();
const next = {
  origin: have.origin || tailnet(), port: have.port || 9140, owner: have.owner ?? '', assistant: have.assistant || 'Hermes', language: have.language ?? '',
  telegram: have.telegram ?? tg, topics: have.topics ?? {}, bots: have.bots ?? {}, privateBots: have.privateBots ?? [], tailscaleSignIn: have.tailscaleSignIn ?? true, jobs: have.jobs ?? {},
};
fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
console.log(`Saved ${file}`);
console.log(`  Address   ${next.origin || 'not found: turn Tailscale on, then run this again'}`);
console.log(`  Telegram  ${next.telegram.userId ? 'direct chat found' : people > 1 ? `${people} people have a direct chat, so none was chosen` : 'no direct chat found'}, ${next.telegram.groupId ? 'group found' : 'no group found'}`);
console.log(next.telegram.userId ? 'Check that "userId" is your own Telegram id: only that person gets the address and a sign-in code in Telegram.' : 'To use Telegram, put your own id in "userId" under "telegram": only that person gets the address and a sign-in code in Telegram.');
console.log('Open the file to add your name, your assistant\'s name and your topic names.');
