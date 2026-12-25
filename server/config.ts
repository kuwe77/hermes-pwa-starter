import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { hermesHome } from './system.ts';

const home = os.homedir();
export const HERMES_HOME = hermesHome();
export const DATA_DIR = process.env.HERMES_PWA_DATA || path.join(home, '.hermes-pwa');
export const DIST = process.env.HERMES_PWA_DIST || path.join(import.meta.dirname, '..', 'dist');

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
fs.chmodSync(DATA_DIR, 0o700);
for (const d of ['files', 'uploads', 'keys']) fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true, mode: 0o700 });

/** Everything that is about you lives in config.json in the data folder, never in this code. `config.example.json` shows every field. */
interface Own {
  origin: string; port: number;
  owner: string; assistant: string; language: string;
  telegram: { userId: string; groupId: string };
  /** Telegram topic number to its name, and to the bot (Hermes profile) that answers in it. */
  topics: Record<string, string>; bots: Record<string, string>;
  /** Hermes profiles that belong to someone else: listed and counted, never opened. */
  privateBots: string[];
  /** False: only a code or a passkey signs a device in, never the Tailscale account alone. */
  tailscaleSignIn: boolean;
  /** What your own scheduled jobs do, by id. `blocked` ones can never be started from the app. */
  jobs: Record<string, { risk: 'safe' | 'careful' | 'blocked'; effect: string; topic?: string; direct?: boolean }>;
}
const DEFAULTS: Own = { origin: '', port: 9140, owner: '', assistant: 'Hermes', language: '', telegram: { userId: '', groupId: '' }, topics: {}, bots: {}, privateBots: [], tailscaleSignIn: true, jobs: {} };
function own(): Own {
  const file = process.env.HERMES_PWA_CONFIG || path.join(DATA_DIR, 'config.json'); if (!fs.existsSync(file)) return DEFAULTS;
  let c: Partial<Own>; try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${file} is not valid JSON: ${(e as Error).message}`); }
  return { ...DEFAULTS, ...c, telegram: { ...DEFAULTS.telegram, ...c.telegram } };
}
const mine = own();

export const PORT = Number(process.env.HERMES_PWA_PORT || mine.port);
/** The one address the app is installed from. Changing it orphans installs and push subscriptions. */
export const PUBLIC_ORIGIN = (process.env.HERMES_PWA_ORIGIN || mine.origin || `http://localhost:${PORT}`).replace(/\/+$/, '');
/** The Tailscale account this computer is signed in to. The installer writes it down each time it runs, so it follows a change of account. Empty: sign in with a code. */
export const TAILSCALE_LOGIN = mine.tailscaleSignIn === true ? tailscaleLogin() : '';
function tailscaleLogin(): string { try { const l = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'installed.json'), 'utf8')).login; return typeof l === 'string' ? l : ''; } catch { return ''; } }
export const LOCAL_ORIGINS = [`http://localhost:${PORT}`, 'http://localhost:5199'];
export const ORIGINS = new Set([PUBLIC_ORIGIN, ...LOCAL_ORIGINS]);
/** What Hermes calls you in a Telegram group ("[Ali] hello"), and what the assistant calls you. */
export const OWNER = mine.owner.trim();
export const ASSISTANT = mine.assistant.trim() || 'Hermes';
/** How the assistant should talk on calls and in new bots, in your own words. */
export const LANGUAGE = mine.language.trim() || 'Speak the language the user speaks. Keep it short and casual.';
/** Without a Telegram group the app shows your direct chat and the chats you start here. */
export const GROUP_CHAT = String(mine.telegram.groupId || 'none');
export const OWNER_ID = String(mine.telegram.userId || 'none');
export const TOPIC_NAMES = mine.topics;
export const TOPIC_BOTS = mine.bots;
export const PRIVATE_BOTS = new Set(mine.privateBots);
export const JOBS = mine.jobs;
