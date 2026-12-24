import { newPairingCode } from '../server/auth.ts';
import { PUBLIC_ORIGIN } from '../server/config.ts';
import { openStore } from '../server/db.ts';

const db = openStore();
const code = newPairingCode(db);
db.close();
console.log(`
  Code   ${code.slice(0, 4)}-${code.slice(4)}   (works once, for 10 minutes)
  App    ${PUBLIC_ORIGIN}

  On iPhone, with Tailscale on:
  1. Open the address in Safari, then Share > Add to Home Screen.
  2. Open Hermes from the Home Screen and type the code there.
     A code used in Safari signs in Safari only, not the Home Screen app.
`);
