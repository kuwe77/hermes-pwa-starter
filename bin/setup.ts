/** Writes config.json in the data folder from what is already on this Mac. Safe to run again: anything you filled in stays.
 *  Reads session names in Hermes' own database (never a message, a key or a password) and the Tailscale name of this Mac. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, HERMES_HOME } from '../server/config.ts';

const HTTPS_PORT = 8447;
const file = path.join(DATA_DIR, 'config.json');
const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};

function tailnet(): string {
  for (const bin of ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']) {
    try { const name = String(JSON.parse(execFileSync(bin, ['status', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 })).Self?.DNSName ?? '').replace(/\.$/, ''); if (name) return `https://${name}:${HTTPS_PORT}`; } catch { /* try the next one */ }
  }
  return '';
}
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
    return { userId: most(n.dm), groupId: most(n.group) };
  } catch { return out; } finally { h.close(); }
}
const tg = telegram();
const next = {
  origin: have.origin || tailnet(), port: have.port || 9140, owner: have.owner ?? '', assistant: have.assistant || 'Hermes', language: have.language ?? '',
  telegram: have.telegram ?? tg, topics: have.topics ?? {}, bots: have.bots ?? {}, privateBots: have.privateBots ?? [], jobs: have.jobs ?? {},
};
fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
console.log(`Saved ${file}`);
console.log(`  Address   ${next.origin || 'not found: turn Tailscale on, then run this again'}`);
console.log(`  Telegram  ${next.telegram.userId ? 'direct chat found' : 'no direct chat found'}, ${next.telegram.groupId ? 'group found' : 'no group found'}`);
console.log('Open the file to add your name, your assistant\'s name and your topic names.');
