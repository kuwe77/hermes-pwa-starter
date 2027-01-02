import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, HERMES_HOME } from './config.ts';

/** The app's own store. Hermes' databases are only ever opened read-only. */
export function openStore(file = path.join(DATA_DIR, 'app.db')): DatabaseSync {
  const db = new DatabaseSync(file);
  if (file !== ':memory:') fs.chmodSync(file, 0o600);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=4000; PRAGMA foreign_keys=ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS topic_prefs(topic_id TEXT PRIMARY KEY, name TEXT, color TEXT, pinned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0, notes_only INTEGER NOT NULL DEFAULT 0, read_at INTEGER NOT NULL DEFAULT 0, draft TEXT);
    CREATE TABLE IF NOT EXISTS app_topics(session_id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sent(client_id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, session_id TEXT, text TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]', via TEXT NOT NULL DEFAULT 'app', at INTEGER NOT NULL, state TEXT NOT NULL, admission_id TEXT, send_at INTEGER, error TEXT);
    CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, text TEXT NOT NULL, files TEXT NOT NULL DEFAULT '[]', at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS groups(room_id TEXT PRIMARY KEY, name TEXT NOT NULL, members TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS group_log(room_id TEXT NOT NULL, seq INTEGER NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, bot TEXT, name TEXT, text TEXT NOT NULL DEFAULT '', talk TEXT, state TEXT, client TEXT, PRIMARY KEY(room_id, seq));
    CREATE INDEX IF NOT EXISTS group_log_at ON group_log(room_id, at);
    CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, source TEXT NOT NULL, topic_id TEXT, json TEXT NOT NULL, state TEXT NOT NULL, needs_you INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, snoozed_until INTEGER, private TEXT NOT NULL DEFAULT '{}');
    CREATE INDEX IF NOT EXISTS cards_topic ON cards(topic_id, created_at);
    CREATE INDEX IF NOT EXISTS cards_open ON cards(needs_you, state, created_at);
    CREATE TABLE IF NOT EXISTS presses(id TEXT PRIMARY KEY, card_id TEXT NOT NULL, action_id TEXT NOT NULL, input TEXT, state TEXT NOT NULL, result TEXT, device_id TEXT, created_at INTEGER NOT NULL, finished_at INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS presses_once ON presses(card_id, action_id) WHERE state IN ('pending','unknown');
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, source TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT, severity TEXT NOT NULL, topic_id TEXT, at INTEGER NOT NULL, received_at INTEGER NOT NULL, test INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS events_at ON events(at);
    CREATE INDEX IF NOT EXISTS events_topic ON events(topic_id, at);
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, sha TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER, topic_id TEXT, session_id TEXT, message_id TEXT, cron_id TEXT, origin TEXT NOT NULL, orig_path TEXT, stored_path TEXT, url TEXT, at INTEGER NOT NULL, saved INTEGER NOT NULL DEFAULT 0);
    CREATE UNIQUE INDEX IF NOT EXISTS files_once ON files(coalesce(orig_path, url), coalesce(message_id, ''));
    CREATE INDEX IF NOT EXISTS files_at ON files(at);
    CREATE INDEX IF NOT EXISTS files_topic ON files(topic_id, at);
    CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, fresh_at INTEGER, revoked_at INTEGER);
    CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, device_id TEXT NOT NULL, public_key BLOB NOT NULL, counter INTEGER NOT NULL, transports TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS locks(device_id TEXT PRIMARY KEY, hash TEXT NOT NULL, after_min INTEGER, shut INTEGER NOT NULL DEFAULT 0, set_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pairing(code_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, used_at INTEGER);
    CREATE TABLE IF NOT EXISTS push_subs(id TEXT PRIMARY KEY, device_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL, last_ok_at INTEGER, last_error TEXT, dead_at INTEGER);
    CREATE TABLE IF NOT EXISTS alerts(card_id TEXT PRIMARY KEY, count INTEGER NOT NULL, next_at INTEGER, last_at INTEGER);
    CREATE TABLE IF NOT EXISTS pa_items(id TEXT PRIMARY KEY, about TEXT NOT NULL, source TEXT NOT NULL, title TEXT NOT NULL, noticed TEXT NOT NULL, why TEXT NOT NULL, plan TEXT NOT NULL, changes INTEGER NOT NULL, draft TEXT NOT NULL, send_to TEXT NOT NULL, link TEXT NOT NULL, mine TEXT, state TEXT NOT NULL, reason TEXT, result TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, answered_at INTEGER);
    CREATE INDEX IF NOT EXISTS pa_items_about ON pa_items(about);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at INTEGER NOT NULL, device_id TEXT, action TEXT NOT NULL, detail TEXT);
  `);
  // Added in 0.6.0: what they typed along with a yes.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('pa_items') WHERE name='note'").get()) db.exec('ALTER TABLE pa_items ADD COLUMN note TEXT');
  return db;
}

/** Read-only handle on one of Hermes' databases. WAL files without a live -shm need immutable mode. */
export function openHermesDb(rel: string): DatabaseSync | null {
  const file = path.isAbsolute(rel) ? rel : path.join(HERMES_HOME, rel);
  if (!fs.existsSync(file)) return null;
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get();
    return db;
  } catch {
    try { return new DatabaseSync(`file:${encodeURI(file)}?immutable=1` as string, { readOnly: true }); } catch { return null; }
  }
}
