import { newPairingCode } from '../server/auth.ts';
import { PUBLIC_ORIGIN, TAILSCALE_LOGIN } from '../server/config.ts';
import { openStore } from '../server/db.ts';
import { how } from './how.ts';

const db = openStore();
const code = newPairingCode(db);
db.close();
console.log(how(PUBLIC_ORIGIN, TAILSCALE_LOGIN, code));
