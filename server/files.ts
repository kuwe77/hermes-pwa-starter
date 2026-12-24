import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import type { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FileItem, MediaItem } from '../shared/types.ts';
import { COOKIE } from './auth.ts';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { DATA_DIR, HERMES_HOME, ORIGINS, PRIVATE_BOTS } from './config.ts';
import { fromHome, program, WINDOWS } from './system.ts';
import { peekHermesDb } from './crons.ts';
import type { Ctx, Env, FilesApi } from './ctx.ts';
import { cleanAssistant } from './hermes/clean.ts';
import { laneSessions, page, routes, type Row } from './hermes/history.ts';

type Kind = FileItem['kind'];
type Meta = Parameters<FilesApi['capture']>[1];
interface FileRow { id: string; sha: string | null; name: string; kind: Kind; mime: string; size: number | null; topic_id: string | null; origin: FileItem['origin']; orig_path: string | null; stored_path: string | null; url: string | null; at: number; saved: number }

const MB = 1024 * 1024;
const CAPTURE_MAX = 500 * MB;
const UPLOAD_MAX = 120 * MB;
/** Hermes takes a picture of up to 25 MB. */
const PICTURE_MAX = 20 * MB;
const TEXT_MAX = 400 * 1024;
/** Room that is always left on the disk: 2 GB, or a tenth of a small one. */
const DISK_RESERVE = 2048 * MB;
const DAY = 86_400_000;
const STORE = path.join(DATA_DIR, 'files');
const INCOMING = path.join(DATA_DIR, 'uploads');
const THUMBS = path.join(DATA_DIR, 'thumbs');

// ---- what may be copied --------------------------------------------------
// A path in a message is untrusted text, so this is an allow list of places plus a deny list of names inside them.
const HERMES_OK = /^(?:cache\/(?:audio|documents|generated|images|scratch|screens|screenshots|videos|vision)|workspace|scratch|uploads|task-artifacts|artifacts|creative|media|image_cache|audio_cache|cron\/output)\/./;
const HOME_NO = /^(?:library|applications|appdata|snap|go)\//;
const DENY_DIR = /(?:^|\/)(?:secrets?|credentials?|keychains?|keys|ssh|cookies?|mcp-tokens|browser-profiles?|private-fill)\//;
const DENY_NAME = [
  /^\./, /\.env(?:\.|$)/, /^env(?:rc)?$/, /^auth\.(?:json|lock)/, /^config\.ya?ml/, /^id_(?:rsa|dsa|ecdsa|ed25519)/, /^(?:authorized_keys|known_hosts|netrc|credentials|cookies|login data|web data|local state|session-token)(?:$|[.-])/,
  /\.(?:pem|key|p8|p12|pfx|der|jks|keystore|kdbx|ppk|asc|gpg|pgp|age|ovpn|keychain|keychain-db|mobileprovision|tfstate|db|db3|sqlite|sqlite3|ldb|mdb|realm)(?:$|[.-])/,
];
const SECRET_WORD = /secret|token|passw|credential|cookie|oauth|keychain|api[ _-]?key|private[ _-]?key|service[ _-]?account|recovery[ _-]?(?:code|key|phrase)|seed[ _-]?phrase/;
const FINISHED = /\.(?:png|jpe?g|gif|webp|heic|avif|svg|mp4|mov|m4v|webm|mp3|m4a|wav|ogg|opus|pdf|docx?|pptx?|html?)$/;

/** Judges a path whose symlinks are already resolved. Lower-cased because file names on macOS and Windows ignore case. On Linux only the two folders themselves are compared as written: another person's home may differ by one capital. */
export function allowedPath(real: string, home: string, hermes: string, platform = process.platform): boolean {
  const plain = (x: string) => (platform === 'win32' ? x.replaceAll('\\', '/') : x); const same = (x: string) => (platform === 'linux' ? plain(x) : plain(x).toLowerCase());
  // `x.kdbx::$DATA` opens x.kdbx on Windows, under a name the list below does not know.
  if (platform === 'win32' && real.indexOf(':', 2) >= 0) return false;
  const whole = same(real); const name = path.posix.basename(whole).toLowerCase();
  if (DENY_NAME.some((r) => r.test(name)) || (SECRET_WORD.test(name) && !FINISHED.test(name))) return false;
  const inside = (root: string) => { const r = `${same(root)}/`; return whole.startsWith(r) ? whole.slice(r.length).toLowerCase() : null; };
  const h = inside(hermes);
  const rel = h ?? inside(home);
  if (rel === null || /(?:^|\/)\./.test(rel) || DENY_DIR.test(rel)) return false;
  return h !== null ? HERMES_OK.test(h.replace(/^profiles\/[^/]+\//, '')) : rel.includes('/') && !HOME_NO.test(rel);
}
/** A renamed database or private key is still one. */
const secretContent = (head: Buffer) => head.toString('latin1', 0, 15) === 'SQLite format 3' || /-----BEGIN [A-Z ]*PRIVATE KEY/.test(head.toString('latin1'));

// ---- type ----------------------------------------------------------------
const EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', avif: 'image/avif', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac',
  pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', epub: 'application/epub+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  html: 'text/html', htm: 'text/html', xhtml: 'application/xhtml+xml', xml: 'application/xml', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', excalidraw: 'application/json', drawio: 'application/xml', ics: 'text/calendar', vcf: 'text/vcard', srt: 'text/plain', vtt: 'text/vtt',
  mmd: 'text/plain', mermaid: 'text/plain', dot: 'text/plain', txt: 'text/plain', log: 'text/plain', ini: 'text/plain', toml: 'text/plain', yaml: 'text/plain', yml: 'text/plain', diff: 'text/plain', patch: 'text/plain', sql: 'text/plain',
  js: 'text/plain', mjs: 'text/plain', cjs: 'text/plain', jsx: 'text/plain', ts: 'text/plain', tsx: 'text/plain', css: 'text/plain', py: 'text/plain', sh: 'text/plain', rb: 'text/plain', go: 'text/plain', rs: 'text/plain', swift: 'text/plain', php: 'text/plain', java: 'text/plain', kt: 'text/plain', c: 'text/plain', h: 'text/plain', cpp: 'text/plain', jsonl: 'text/plain',
};
const extOf = (name: string) => path.extname(name).slice(1).toLowerCase();
const isText = (mime: string) => mime.startsWith('text/') || /^application\/(?:json|xml|xhtml\+xml)$/.test(mime) || mime === 'image/svg+xml';

function magic(b: Buffer, ext: string): string | null {
  const s = b.toString('latin1', 0, 16);
  if (s.startsWith('\x89PNG')) return 'image/png';
  if (s.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(s)) return 'image/gif';
  if (s.startsWith('RIFF')) return ({ WEBP: 'image/webp', WAVE: 'audio/wav' } as Record<string, string>)[s.slice(8, 12)] ?? 'application/octet-stream';
  if (s.slice(4, 8) === 'ftyp') {
    const brand = s.slice(8, 12);
    return /^(?:hei|hev|mif1|msf1)/.test(brand) ? 'image/heic' : /^avi[fs]/.test(brand) ? 'image/avif' : /^M4[AB]/.test(brand) ? 'audio/mp4' : brand === 'qt  ' ? 'video/quicktime' : ext === 'm4a' ? 'audio/mp4' : 'video/mp4';
  }
  if (s.startsWith('\x1a\x45\xdf\xa3')) return ext === 'mkv' ? 'video/x-matroska' : 'video/webm';
  if (s.startsWith('ID3') || /^\xff[\xfb\xfa\xf3\xf2\xe3\xe2]/.test(s)) return 'audio/mpeg';
  if (/^\xff[\xf1\xf9]/.test(s)) return 'audio/aac';
  if (s.startsWith('OggS')) return 'audio/ogg';
  if (s.startsWith('fLaC')) return 'audio/flac';
  if (s.startsWith('%PDF-')) return 'application/pdf';
  if (s.startsWith('PK\x03\x04')) return /^(?:docx|xlsx|pptx|epub)$/.test(ext) ? EXT[ext] : 'application/zip';
  if (s.startsWith('\x1f\x8b')) return 'application/gzip';
  if (s.startsWith('\xd0\xcf\x11\xe0')) return /^(?:doc|xls|ppt)$/.test(ext) ? EXT[ext] : 'application/octet-stream';
  return null;
}
/** Content decides. The extension only refines what the bytes already allow. */
export function sniff(head: Buffer, name: string): string {
  const ext = extOf(name);
  const m = magic(head, ext);
  if (m) return m;
  if (head.includes(0)) return 'application/octet-stream';
  if (EXT[ext] && isText(EXT[ext])) return EXT[ext];
  const t = head.toString('utf8').replace(/^\uFEFF/, '').trimStart().slice(0, 400).toLowerCase();
  if (/^(?:<!--[\s\S]*?-->\s*)?(?:<!doctype html|<html)/.test(t)) return 'text/html';
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!doctype svg[^>]*>\s*)*<svg[\s>]/.test(t)) return 'image/svg+xml';
  return t.startsWith('<?xml') ? 'application/xml' : 'text/plain';
}
export function kindOf(mime: string, name: string): Kind {
  if (mime === 'image/svg+xml' || /^(?:excalidraw|drawio|mmd|mermaid|dot)$/.test(extOf(name))) return 'diagram';
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return 'page';
  const top = mime.split('/')[0];
  return top === 'image' || top === 'video' || top === 'audio' ? top : 'document';
}
/** Hermes stores inbound media as img_<hex>.jpg and doc_<hex>_<real name>. */
export function displayName(p: string): string {
  const base = path.basename(p);
  const kept = base.match(/^(?:img|image|doc|document|file|audio|voice|video)_[0-9a-f]{8,}_(.+)$/i);
  if (kept) return kept[1];
  const bare = base.match(/^(?:(img|image|doc|document|file|audio|voice|video|computer_use)_)?[0-9a-f]{8,}(\.\w{1,6})?$/i);
  if (!bare || (!bare[1] && base.length < 32)) return base;
  const word: Record<string, string> = { img: 'Photo', image: 'Photo', doc: 'Document', document: 'Document', audio: 'Audio', voice: 'Voice note', video: 'Video', computer_use: 'Screenshot' };
  return (word[bare[1]?.toLowerCase() ?? ''] ?? 'File') + (bare[2] ?? '');
}

// ---- finished work in folders ----------------------------------------------
/** Folders Hermes fills without mentioning the file in a chat. `loose` means only finished outputs count, because the folder is mostly working material. */
const SHELVES: { dir: string; loose?: boolean }[] = [{ dir: 'artifacts' }, { dir: 'task-artifacts' }, { dir: 'creative', loose: true }];
const SHELF_KEEP = /\.(?:pdf|png|jpe?g|webp|gif|heic|svg|mp4|m4v|mov|mp3|m4a|docx?|xlsx?|pptx?|csv|zip|html?)$/i;
const SHELF_DONE = /^(?:deliver\w*|exports?|out|outputs?|renders?|finals?)$/i;
const SHELF_SKIP = /^(?:node_modules|removed|frames?.*|full.*|mob.*|vt|prints?|stills?|assets?|compositions?|sources?(?:-.*)?|src|public|raw|refs?|references?|te?mp|cache|thumb.*|snapshots?|drafts?|audio|voice.*|lines?)$/i;
const NUMBERED = /\d{3,}\.(?:png|jpe?g|webp)$/i;

// ---- links worth keeping ---------------------------------------------------
const PAGE_HOST = /(?:^|\.)(?:vercel\.app|pages\.dev|netlify\.app|github\.io|workers\.dev|r2\.dev|notion\.site|gamma\.site|lovable\.app)$/;
const PRIVATE_PARAM = /token|sig|secret|auth|passw|session|credential|code|jwt|^key$|api_?key/i;

/** Published pages, PDFs, Drive, Docs, Figma and GitHub. Links that carry a credential are never stored. */
export function importantLinks(text: string): { url: string; name: string; kind: 'link' | 'page'; mime: string }[] {
  const out = new Map<string, { url: string; name: string; kind: 'link' | 'page'; mime: string }>();
  for (const m of text.matchAll(/(?:\[([^\]\n]{1,200})\]\()?(https?:\/\/[^\s<>"'`|\\]+)/g)) {
    let raw = m[2];
    if (m[1] !== undefined) raw = raw.replace(/\).*$/, '');
    raw = raw.replace(/[).,;:!?*_\]}…]+$/, '');
    let u: URL; try { u = new URL(raw); } catch { continue; }
    if (u.username || u.password || [...u.searchParams.keys()].some((k) => PRIVATE_PARAM.test(k)) || PRIVATE_PARAM.test(u.hash.split('=')[0]) && u.hash.includes('=')) continue;
    for (const k of [...u.searchParams.keys()]) if (/^(?:utm_|fbclid|gclid)/.test(k)) u.searchParams.delete(k);
    const host = u.hostname.replace(/^www\./, ''); const seg = u.pathname.split('/').filter(Boolean);
    const pdf = /\.pdf$/i.test(u.pathname);
    let kind: 'link' | 'page' = 'link'; let name = '';
    if (host === 'docs.google.com') name = ({ document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides', forms: 'Google Form' } as Record<string, string>)[seg[0]] ?? '';
    else if (host === 'drive.google.com' && seg.length) name = seg.includes('folders') ? 'Google Drive folder' : 'Google Drive file';
    else if (host === 'figma.com' && seg.length > 1) name = seg[2] ? decode(seg[2]).replace(/-/g, ' ') : 'Figma file';
    else if ((host === 'github.com' && seg.length > 1) || (host === 'gist.github.com' && seg.length)) name = seg.slice(0, 2).join('/') + (/^(?:pull|issues)$/.test(seg[2] ?? '') && seg[3] ? ` #${seg[3]}` : '');
    else if ((PAGE_HOST.test(host) && !pdf && (!extOf(u.pathname) || /\.html?$/i.test(u.pathname))) || (host === 'claude.ai' && seg.some((s) => /^artifacts?$/.test(s)))) { kind = 'page'; name = host + (seg.length ? '/' + seg.map(decode).join('/') : ''); }
    if (pdf) name = decode(seg[seg.length - 1]);
    if (!name) continue;
    const label = m[1]?.replace(/[*_`]/g, '').trim();
    if (label && !/^https?:/.test(label)) name = label;
    if (!out.has(u.href)) out.set(u.href, { url: u.href, name: name.slice(0, 200), kind, mime: pdf ? 'application/pdf' : 'text/html' });
  }
  return [...out.values()];
}
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** What a cron run actually said: its response, or everything below the rule for a script job. The prompt is not output. */
export function cronOutput(doc: string): string {
  doc = doc.replace(/\r\n?/g, '\n'); // Hermes on Windows writes both.
  const i = doc.lastIndexOf('\n## Response\n');
  if (i >= 0) return doc.slice(i + 13);
  const rule = doc.indexOf('\n---\n');
  return doc.includes('\n## Prompt\n') || rule < 0 ? '' : doc.slice(rule + 5);
}
const PLAIN_PATH = /(?:^|[\s`"'(:])((?:~\/|\/(?:Users|home|root)\/|[A-Za-z]:[\\/])[^\n`"'<>|]+?\.(?:png|jpe?g|webp|gif|mp4|mov|mp3|m4a|pdf|docx|xlsx|pptx|csv|html|svg|zip))(?=$|[\s`"'),.])/gim;

// ---- serving ---------------------------------------------------------------
const INERT = "default-src data: blob:; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data: blob:; connect-src data: blob:; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'; frame-ancestors 'self'";
/** Agent-made pages run in an opaque origin, so they never see the app's cookie, storage or API. */
export function serving(mime: string): { type: string; csp: string; inline: boolean } {
  if (mime === 'text/html') return { type: 'text/html; charset=utf-8', csp: `sandbox allow-scripts; ${INERT}`, inline: true };
  if (mime === 'image/svg+xml' || /^application\/(?:xml|xhtml\+xml)$/.test(mime)) return { type: mime, csp: "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'", inline: true };
  // Scripts and styles go out as plain text; with nosniff the app itself cannot be tricked into loading them.
  if (isText(mime)) return { type: 'text/plain; charset=utf-8', csp: "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'", inline: true };
  if (mime === 'application/pdf') return { type: mime, csp: "frame-ancestors 'self'", inline: true };
  return { type: mime, csp: "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'", inline: /^(?:image|video|audio)\//.test(mime) };
}
/** One byte range, `null` for the whole file, `false` when it cannot be satisfied. Several ranges fall back to the whole file. */
export function parseRange(h: string | undefined, size: number): { start: number; end: number } | null | false {
  const m = h?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[1] && m[2] && Number(m[2]) < start) return null;
  return start >= size || (!m[1] && Number(m[2]) === 0) ? false : { start, end };
}
const disposition = (how: 'inline' | 'attachment', name: string) => `${how}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;
const cleanName = (n: string) => path.basename(n.replace(/\\/g, '/')).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(-180) || 'File';

export function createFiles(db: DatabaseSync, opts: { index?: boolean } = {}): FilesApi & { register(app: Hono<Env>, ctx: Ctx): void; indexNow(ctx: Ctx): Promise<void> } {
  db.exec(`CREATE INDEX IF NOT EXISTS files_sha ON files(sha);
    CREATE TABLE IF NOT EXISTS files_seen(key TEXT PRIMARY KEY, done INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pictures_sent(name TEXT PRIMARY KEY, file_id TEXT NOT NULL)`);
  for (const d of [STORE, INCOMING, THUMBS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  const real = (p: string) => { try { return fs.realpathSync.native(p); } catch { return p; } };
  const home = real(os.homedir()); const hermes = real(HERMES_HOME);
  const q = {
    seen: db.prepare("SELECT id, stored_path FROM files WHERE coalesce(orig_path, url)=? AND coalesce(message_id, '')=?"),
    get: db.prepare('SELECT * FROM files WHERE id=?'),
    given: db.prepare('SELECT id FROM files WHERE id LIKE ? LIMIT 1'),
    pictured: db.prepare('SELECT f.id FROM pictures_sent p JOIN files f ON f.id=p.file_id WHERE p.name=?'),
    picture: db.prepare('INSERT OR REPLACE INTO pictures_sent(name,file_id) VALUES(?,?)'),
    // A saved file stays saved when it is mentioned again.
    add: db.prepare(`INSERT OR IGNORE INTO files(id,sha,name,kind,mime,size,topic_id,session_id,message_id,cron_id,origin,orig_path,stored_path,url,at,saved)
      SELECT v.*, EXISTS(SELECT 1 FROM files f WHERE f.saved=1 AND (f.sha=v.sha OR coalesce(f.orig_path, f.url)=v.url)) FROM (SELECT ? id,? sha,? name,? kind,? mime,? size,? topic_id,? session_id,? message_id,? cron_id,? origin,? orig_path,? stored_path,? url,? at) v`),
    found: db.prepare('UPDATE files SET sha=?,kind=?,mime=?,size=?,stored_path=? WHERE id=?'),
    save: db.prepare('UPDATE files SET saved=? WHERE id=? OR sha=? OR coalesce(orig_path, url)=?'),
    earlier: db.prepare('SELECT sha,mime,size,stored_path FROM files WHERE coalesce(orig_path, url)=? AND stored_path IS NOT NULL ORDER BY abs(at-?) LIMIT 1'),
    mark: db.prepare('INSERT INTO files_seen(key,done) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET done=excluded.done'),
    known: db.prepare('SELECT 1 FROM files WHERE orig_path=? AND size=? AND stored_path IS NOT NULL'),
    stale: db.prepare("SELECT id FROM files WHERE orig_path=? AND message_id IS NULL AND cron_id IS NULL AND origin='assistant' AND saved=0"),
    drop: db.prepare('DELETE FROM files WHERE id=?'),
    marked: db.prepare('SELECT done FROM files_seen WHERE key=?'),
  };
  const row = (id: string) => q.get.get(id) as unknown as FileRow | undefined;

  // ---- store ---------------------------------------------------------------
  /** Hash in chunks: about 0.15 s for the largest file allowed, and never held in memory. */
  function digest(file: string): { sha: string; head: Buffer } {
    const fd = fs.openSync(file, 'r');
    try {
      const h = createHash('sha256'); const buf = Buffer.allocUnsafe(MB); let head: Buffer | null = null;
      for (let n; (n = fs.readSync(fd, buf, 0, MB, null)) > 0;) { h.update(buf.subarray(0, n)); head ??= Buffer.from(buf.subarray(0, Math.min(n, 4096))); }
      return { sha: h.digest('hex'), head: head ?? Buffer.alloc(0) };
    } finally { fs.closeSync(fd); }
  }
  function adopt(tmp: string, sha: string): string {
    const dest = path.join(STORE, sha.slice(0, 2), sha);
    if (fs.existsSync(dest)) fs.unlinkSync(tmp);
    else { fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 }); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, dest); }
    return dest;
  }
  const roomFor = (size: number) => { const s = fs.statfsSync(DATA_DIR); return s.bavail * s.bsize > Math.min(DISK_RESERVE, (s.blocks * s.bsize) / 10) + size; };

  function capture(input: string, meta: Meta): string | null {
    if (typeof input !== 'string' || input.includes('\0') || input.length > 1024) return null;
    const p = path.normalize(fromHome(input));
    // On Windows only a path on a drive: looking at \\\\name\\share would sign in to a stranger's machine.
    if (!path.isAbsolute(p) || (WINDOWS && !/^[A-Za-z]:\\/.test(p))) return null;
    const mine = given(p); if (mine) return mine;
    // A cron rewrites the same path every run, so each run keeps its own copy.
    const key = meta.messageId ?? (meta.cronId ? `cron:${meta.cronId}:${meta.at}` : '');
    const old = q.seen.get(p, key) as { id: string; stored_path: string | null } | undefined;
    if (old?.stored_path) return old.id;
    const name = cleanName(displayName(p));
    const put = (sha: string | null, mime: string, size: number | null, stored: string | null) => {
      const kind = kindOf(mime, name);
      if (old) { if (stored) q.found.run(sha, kind, mime, size, stored, old.id); return old.id; }
      const id = randomUUID();
      q.add.run(id, sha, name, kind, mime, size, meta.topicId, meta.sessionId ?? null, key || null, meta.cronId ?? null, meta.origin, p, stored, null, meta.at);
      return id;
    };
    let src: string; let st: fs.Stats;
    try { src = fs.realpathSync.native(p); st = fs.statSync(src); } catch (e) {
      // Remembered so the library can say it existed; looked for again on the next read.
      // Cache names are unique, so an earlier copy under the same name is the same file.
      const twin = /[\\/]cache[\\/]/.test(p) ? (q.earlier.get(p, meta.at) as { sha: string; mime: string; size: number; stored_path: string } | undefined) : undefined;
      if (twin) return put(twin.sha, twin.mime, twin.size, twin.stored_path);
      const lost = path.join(real(path.dirname(p)), path.basename(p));
      if (!old && (e as NodeJS.ErrnoException).code === 'ENOENT' && allowedPath(lost, home, hermes)) put(null, EXT[extOf(p)] ?? 'application/octet-stream', null, null);
      return null;
    }
    if (!allowedPath(src, home, hermes) || !allowedPath(path.join(real(path.dirname(p)), path.basename(p)), home, hermes) || !st.isFile() || st.size > CAPTURE_MAX) return null;
    const tmp = path.join(INCOMING, `in-${randomUUID()}`);
    try {
      if (!roomFor(st.size)) return null;
      fs.copyFileSync(src, tmp, fs.constants.COPYFILE_FICLONE);
      const { sha, head } = digest(tmp);
      if (secretContent(head)) return null;
      const size = fs.statSync(tmp).size;
      return put(sha, sniff(head, p), size, adopt(tmp, sha));
    } catch (e) { console.error('[files] capture', (e as NodeJS.ErrnoException).code ?? (e as Error).message); return null; }
    finally { fs.rmSync(tmp, { force: true }); }
  }

  async function upload(file: File, topicId: string | null): Promise<string> {
    if (!file.size) throw new HttpError(400, 'That file is empty', 'empty');
    if (file.size > UPLOAD_MAX) throw tooBig();
    if (!roomFor(file.size)) throw new HttpError(507, 'The computer is almost out of disk space, so this was not saved', 'disk_full');
    const tmp = path.join(INCOMING, `in-${randomUUID()}`);
    try {
      await pipeline(Readable.fromWeb(file.stream() as any), fs.createWriteStream(tmp, { mode: 0o600 }));
      const { sha, head } = digest(tmp); const name = cleanName(file.name || 'File'); const mime = sniff(head, name); const id = randomUUID();
      q.add.run(id, sha, name, kindOf(mime, name), mime, file.size, topicId, null, null, null, 'you', null, adopt(tmp, sha), null, Date.now());
      return id;
    } finally { fs.rmSync(tmp, { force: true }); }
  }
  const tooBig = () => new HttpError(413, 'That is over 120 MB. Try a smaller file.', 'too_big');

  function media(id: string): MediaItem | null {
    const r = row(id);
    if (!r || r.url) return null;
    const kind = r.kind === 'image' || r.kind === 'video' || r.kind === 'audio' ? r.kind : r.mime === 'image/svg+xml' ? 'image' : 'document';
    return { fileId: r.id, kind, name: r.name, mime: r.mime, size: r.size, ...(r.stored_path ? {} : { missing: true }) };
  }
  function storedPath(id: string): string | null { const p = row(id)?.stored_path; return p && fs.existsSync(p) ? p : null; }

  // ---- for Hermes --------------------------------------------------------------
  // Where Hermes itself keeps what arrives by Telegram, under the same kind of name, so it is looked after and cleared out like the rest.
  const DOCS = path.join(HERMES_HOME, 'cache/documents');
  /** The file they sent from here, given the path Hermes was told. It is still under its own name and is not a second file. */
  const given = (p: string) => { if (/^upload_/.test(path.basename(p)) && p.startsWith(`${path.dirname(DOCS)}${path.sep}`)) return (q.pictured.get(path.basename(p)) as { id: string } | undefined)?.id ?? null; const m = /^doc_([0-9a-f]{8})([0-9a-f]{4})_/.exec(path.basename(p)); return m && path.dirname(p) === DOCS ? (q.given.get(`${m[1]}-${m[2]}-%`) as { id: string } | undefined)?.id ?? null : null; };
  /** Hermes gives a picture a name of its own. Remembered, so the chat shows their file and not a copy of it. */
  const pictured = (id: string, p: string) => { if (typeof p === 'string' && p) q.picture.run(path.basename(p), id); };
  function handOver(id: string): string | null {
    const r = row(id); const src = storedPath(id); if (!r || !src) return null;
    // Plain letters only: the path is read back out of a sentence.
    const ext = extOf(r.name); const stem = r.name.slice(0, ext ? -(ext.length + 1) : undefined).normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'file';
    const to = path.join(DOCS, `doc_${id.replace('-', '').slice(0, 12)}_${stem}.${/^[a-z0-9]{1,12}$/.test(ext) ? ext : isText(r.mime) ? 'txt' : 'bin'}`);
    if (fs.existsSync(to) && fs.statSync(to).size === r.size) return to;
    fs.mkdirSync(DOCS, { recursive: true, mode: 0o700 });
    // Named into place whole, so Hermes can never open half of one.
    const tmp = path.join(DOCS, `.in-${randomUUID()}`);
    try { fs.copyFileSync(src, tmp, fs.constants.COPYFILE_FICLONE); fs.chmodSync(tmp, 0o600); fs.renameSync(tmp, to); } finally { fs.rmSync(tmp, { force: true }); }
    const now = new Date(); fs.utimesSync(to, now, now);
    return to;
  }
  async function asPicture(id: string): Promise<{ path: string; mime: string } | null> {
    const r = row(id); const src = storedPath(id); if (!r || !src || !r.mime.startsWith('image/') || r.mime === 'image/svg+xml') return null;
    if (/^image\/(?:png|jpeg|gif|webp)$/.test(r.mime) && (r.size ?? 0) <= PICTURE_MAX) return { path: src, mime: r.mime };
    const small = await thumb(r, src, 1440); return small === null ? null : { path: small, mime: 'image/webp' };
  }

  // ---- thumbnails ------------------------------------------------------------
  const ffmpeg = program('ffmpeg'); const heif = program('heif-convert');
  const making = new Map<string, Promise<string | null>>(); const hopeless = new Set<string>();
  let lane: Promise<unknown> = Promise.resolve();
  const run = (cmd: string, args: string[]) => new Promise<Buffer>((ok, no) => execFile(cmd, args, { encoding: 'buffer', timeout: 20_000, maxBuffer: 60 * MB }, (e, out) => (e ? no(e) : ok(out))));
  /** `file` is the only protocol allowed, so a crafted video cannot make ffmpeg fetch anything. */
  const frame = (src: string, at: string) => run(ffmpeg!, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-ss', at, '-i', `file:${src}`, '-frames:v', '1', '-vf', "scale='min(1440,iw)':-2", '-f', 'image2pipe', '-c:v', 'png', 'pipe:1']);
  async function picture(r: FileRow, src: string): Promise<string | Buffer | null> {
    if (r.mime.startsWith('video/')) {
      if (!ffmpeg) return null;
      const later = await frame(src, '1').catch(() => null);
      return later?.length ? later : frame(src, '0');
    }
    if (r.mime === 'image/heic') { // sharp's build has no HEVC decoder. macOS has one, and on Linux heif-convert (libheif) is one.
      const jpg = path.join(INCOMING, `in-${randomUUID()}.jpg`);
      try { if (process.platform === 'darwin') await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', '1600', src, '--out', jpg]); else if (heif) await run(heif, [src, jpg]); else return null; return fs.readFileSync(jpg); } finally { fs.rmSync(jpg, { force: true }); }
    }
    // Read as bytes, not a path, so an SVG has no folder to pull neighbouring files from.
    if (r.mime === 'image/svg+xml') return (r.size ?? 0) > 5 * MB ? null : fs.readFileSync(src);
    return r.mime.startsWith('image/') ? src : null;
  }
  function thumb(r: FileRow, src: string, w: number): Promise<string | null> {
    const out = path.join(THUMBS, `${r.sha}-${w}.webp`);
    if (fs.existsSync(out)) return Promise.resolve(out);
    if (hopeless.has(r.sha!)) return Promise.resolve(null);
    let job = making.get(out);
    if (!job) {
      // One at a time: a full grid of photos must not crowd out the live chat on the same computer.
      job = lane.then(async () => {
        const from = await picture(r, src);
        if (!from) return null;
        const sharp = (await import('sharp')).default; const tmp = `${out}.${randomUUID()}`;
        await sharp(from).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 78 }).toFile(tmp);
        fs.renameSync(tmp, out);
        return out;
      }).catch(() => { hopeless.add(r.sha!); return null; }).finally(() => making.delete(out));
      lane = job; making.set(out, job);
    }
    return job;
  }

  // ---- background index --------------------------------------------------------
  const tick = () => new Promise<void>((r) => setImmediate(r));
  const pause = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref(); });
  function link(text: string, m: { topicId: string | null; sessionId?: string; key: string; cronId?: string; at: number }) {
    for (const l of importantLinks(text)) q.add.run(randomUUID(), null, l.name, l.kind, l.mime, null, m.topicId, m.sessionId ?? null, m.key, m.cronId ?? null, 'link', null, null, l.url, m.at);
  }
  const doneTo = (key: string) => (q.marked.get(key) as { done: number } | undefined)?.done ?? 0;
  /** Reads back from the newest row until it meets rows it has seen, then works forward by row id so a restart carries on.
   *  Times cannot be the cursor: a compaction stamps many rows with one time, and paging by time skips some of them. */
  async function indexSession(sid: string, topicId: string) {
    const key = `s:${sid}`; const done = doneTo(key); let rows: Row[] = [];
    for (let n = 40; n <= 2560; n *= 4) {
      rows = page([sid], Number.MAX_SAFE_INTEGER, n);
      if (rows.length < n || rows.filter((r) => r.id <= done).length >= 10) break;
      await pause(20);
    }
    for (const [i, r] of rows.filter((r) => r.id > done).sort((a, b) => a.id - b.id).entries()) {
      for (const p of r.clean.paths) { capture(p, { topicId, sessionId: sid, messageId: String(r.id), origin: r.role === 'user' ? 'you' : 'assistant', at: r.at }); await tick(); }
      link(r.clean.text, { topicId, sessionId: sid, key: String(r.id), at: r.at });
      q.mark.run(key, r.id);
      if (i % 20 === 19) await pause(20);
    }
  }
  async function indexCrons(ctx: Ctx) {
    const dir = path.join(HERMES_HOME, 'cron/output');
    if (!fs.existsSync(dir)) return;
    const deliver = new Map<string, string>();
    try { const j = JSON.parse(fs.readFileSync(path.join(HERMES_HOME, 'cron/jobs.json'), 'utf8')); for (const x of Object.values(j.jobs ?? j) as any[]) deliver.set(String(x.id), String(x.deliver ?? '')); } catch {}
    for (const job of fs.readdirSync(dir)) {
      const key = `cron:${job}`; const done = doneTo(key);
      let names: string[]; try { names = fs.readdirSync(path.join(dir, job)).sort(); } catch { continue; }
      const topicId = deliver.has(job) ? ctx.topics.fromDeliver(deliver.get(job)!) : null;
      for (const f of names) {
        const t = f.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)\.md$/)?.slice(1).map(Number);
        const at = t ? new Date(t[0], t[1] - 1, t[2], t[3], t[4], t[5]).getTime() : 0;
        if (at <= done) continue;
        const file = path.join(dir, job, f);
        try {
          const text = fs.statSync(file).size > 2 * MB ? '' : cronOutput(fs.readFileSync(file, 'utf8'));
          const said = cleanAssistant(text);
          for (const p of new Set([...said.paths, ...[...said.text.matchAll(PLAIN_PATH)].map((m) => m[1])])) capture(p, { topicId, cronId: job, origin: 'cron', at }); if (topicId) ctx.topics.touch(topicId);
          link(said.text, { topicId, key: `cron:${job}:${at}`, cronId: job, at });
        } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
        q.mark.run(key, at);
        await tick();
      }
    }
  }
  /** Finished files under one shelf, newest first. Walks names only, and never into working folders. */
  async function onShelf(shelf: (typeof SHELVES)[number]): Promise<{ file: string; at: number; size: number }[]> {
    const out: { file: string; at: number; size: number }[] = []; let left = 20_000;
    const walk = async (dir: string, depth: number, done: boolean): Promise<void> => {
      let all: fs.Dirent[]; try { all = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      if ((left -= all.length) < 0) return;
      const files = all.filter((e) => e.isFile() && SHELF_KEEP.test(e.name) && !/^[._]/.test(e.name));
      // A long numbered run of pictures is a video taken apart, whatever the folder is called.
      const frames = files.filter((e) => NUMBERED.test(e.name)).length > 24;
      for (const e of files) {
        if (frames && NUMBERED.test(e.name)) continue;
        if (!done && !(depth <= 1 && /\.(?:pdf|mp4|mov|docx|xlsx|pptx)$/i.test(e.name))) continue;
        const file = path.join(dir, e.name); const st = fs.statSync(file, { throwIfNoEntry: false });
        if (st) out.push({ file, at: Math.round(st.mtimeMs), size: st.size });
      }
      await tick();
      if (depth < 6) for (const e of all) if (e.isDirectory() && !/^[._]/.test(e.name) && !SHELF_SKIP.test(e.name)) await walk(path.join(dir, e.name), depth + 1, done || SHELF_DONE.test(e.name));
    };
    await walk(path.join(HERMES_HOME, shelf.dir), 0, !shelf.loose);
    return out.sort((a, b) => b.at - a.at);
  }
  async function indexShelves() {
    // Many at once would hold up the live chat on the same computer. The next pass carries on from here.
    let budget = 200;
    for (const shelf of SHELVES) for (const { file, at, size } of await onShelf(shelf)) {
      const key = `disk:${file}`;
      if (doneTo(key) === at) continue;
      if (budget-- <= 0 || !roomFor(size)) return;
      // Already here from a chat, with its topic. A second entry without one would hide it.
      if (!q.known.get(file, size)) {
        // The same path written again is the newer version of that file.
        for (const r of q.stale.all(file) as { id: string }[]) q.drop.run(r.id);
        capture(file, { topicId: null, origin: 'assistant', at });
      }
      q.mark.run(key, at);
      await pause(5);
    }
  }
  /** Files the other bots sent in their own chats. The private one is never opened. */
  async function indexBots() {
    let bots: string[]; try { bots = fs.readdirSync(path.join(HERMES_HOME, 'profiles')); } catch { return; }
    for (const bot of bots.filter((b) => !PRIVATE_BOTS.has(b))) {
      const key = `bot:${bot}`; let rows: { id: number; content: string; timestamp: number }[] = [];
      const x = peekHermesDb(path.join(HERMES_HOME, 'profiles', bot, 'state.db'));
      if (!x) continue;
      try { rows = x.prepare("SELECT id, content, timestamp FROM messages WHERE id>? AND role='assistant' AND content LIKE '%MEDIA:%' ORDER BY id LIMIT 100").all(doneTo(key)) as typeof rows; } catch (e) { console.error('[files] index bot', bot, (e as Error).message); } finally { x.close(); }
      for (const r of rows) {
        for (const p of cleanAssistant(String(r.content)).paths) if (![...PRIVATE_BOTS].some((b) => p.replaceAll('\\', '/').includes(`/profiles/${b}/`))) capture(p, { topicId: null, messageId: `${key}:${r.id}`, origin: 'assistant', at: Math.round(r.timestamp * 1000) });
        q.mark.run(key, r.id);
        await pause(5);
      }
    }
  }
  let indexing: Promise<void> | null = null;
  function indexNow(ctx: Ctx): Promise<void> {
    return (indexing ??= (async () => {
      try {
        for (const r of routes()) for (const sid of laneSessions(r.sessionKey, r.sessionId)) await indexSession(sid, r.threadId ? `t:${r.threadId}` : 'dm');
        for (const t of ctx.topics.list()) if (t.kind === 'app' && t.sessionId) await indexSession(t.sessionId, t.id);
      } catch (e) { console.error('[files] index sessions', (e as Error).message); }
      try { await indexCrons(ctx); } catch (e) { console.error('[files] index crons', (e as Error).message); }
      try { await indexShelves(); await indexBots(); } catch (e) { console.error('[files] index folders', (e as Error).message); }
    })().finally(() => { indexing = null; }));
  }

  // ---- routes ------------------------------------------------------------------
  function register(app: Hono<Env>, ctx: Ctx) {
    const item = (r: FileRow): FileItem => ({ id: r.id, name: r.name, kind: r.kind, mime: r.mime, size: r.size, topicId: r.topic_id, topicName: (r.topic_id && ctx.topics.get(r.topic_id)?.name) || null, origin: r.origin, at: r.at, missing: !r.url && !r.stored_path, url: r.url, saved: !!r.saved });
    const need = (id: string) => { const r = row(id); if (!r) throw new HttpError(404, 'That file is not here', 'no_file'); return r; };
    const stored = (r: FileRow) => {
      if (r.url) throw new HttpError(404, 'That is a link, so there is no file to open here', 'is_link');
      const p = storedPath(r.id);
      if (!p) throw new HttpError(404, 'Hermes deleted that file before it could be saved', 'missing');
      return p;
    };
    const form = (c: Context) => c.req.formData().catch(() => { throw new HttpError(400, 'That upload did not arrive whole. Try again.', 'bad_upload'); });
    const cap = (onError: (c: Context) => Response) => bodyLimit({ maxSize: UPLOAD_MAX + MB, onError });

    app.get('/api/files', (c) => {
      const where = ['1=1']; const args: (string | number)[] = [];
      const topic = c.req.query('topicId'); const kinds = c.req.query('kind')?.split(',').filter(Boolean); const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER;
      const limit = Math.min(Math.max(Math.trunc(Number(c.req.query('limit'))) || 40, 1), 200);
      if (topic) { where.push('f.topic_id=?'); args.push(topic); }
      if (kinds?.length) { where.push(`f.kind IN (${kinds.map(() => '?')})`); args.push(...kinds); }
      if (/^(?:1|true)$/.test(c.req.query('saved') ?? '')) where.push('f.saved=1');
      if (/^(?:0|false)$/.test(c.req.query('missing') ?? '')) where.push('(f.stored_path IS NOT NULL OR f.url IS NOT NULL)');
      const words = (c.req.query('q') ?? '').split(/\s+/).filter(Boolean).slice(0, 8);
      for (const w of words) { where.push("(f.name LIKE ? ESCAPE '\\' OR f.url LIKE ? ESCAPE '\\')"); const like = `%${w.replace(/[\\%_]/g, '\\$&')}%`; args.push(like, like); }
      // The same file or link mentioned again is one entry, at its newest mention. A search may have matched an older name.
      const again = (same: string) => `NOT EXISTS (SELECT 1 FROM files n WHERE ${same}${words.length ? ' AND n.name=f.name' : ''} AND (n.at>f.at OR (n.at=f.at AND n.id>f.id))${topic ? ' AND n.topic_id=f.topic_id' : ''})`;
      where.push(`CASE WHEN f.sha IS NULL THEN ${again('coalesce(n.orig_path,n.url)=coalesce(f.orig_path,f.url)')} ELSE ${again('n.sha=f.sha')} END`);
      const sql = `SELECT f.* FROM files f WHERE ${where.join(' AND ')}`;
      const rows = db.prepare(`${sql} AND f.at<? ORDER BY f.at DESC, f.id DESC LIMIT ?`).all(...args, before, limit + 1) as unknown as FileRow[];
      const more = rows.length > limit;
      let items = rows.slice(0, limit);
      // One message can carry many files with one time. Keep them on one page or `before` would skip the rest.
      if (more && rows[limit].at === items[limit - 1].at) items = [...items.filter((r) => r.at !== rows[limit].at), ...(db.prepare(`${sql} AND f.at=? ORDER BY f.id DESC`).all(...args, rows[limit].at) as unknown as FileRow[])];
      const rest = more && db.prepare(`${sql} AND f.at<? LIMIT 1`).get(...args, items.at(-1)!.at);
      return c.json({ items: items.map(item), before: rest ? items.at(-1)!.at : null });
    });
    app.get('/api/files/:id', (c) => c.json(item(need(c.req.param('id')))));
    app.get('/api/files/:id/raw', (c) => {
      const r = need(c.req.param('id')); const p = stored(r); const size = fs.statSync(p).size;
      const { type, csp, inline } = serving(r.mime); const etag = `"${r.sha}"`;
      const head: Record<string, string> = {
        'content-type': type, 'content-security-policy': csp, 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin', 'accept-ranges': 'bytes', etag, 'cache-control': 'private, max-age=604800, immutable',
        'content-disposition': disposition(c.req.query('download') === '1' || !inline ? 'attachment' : 'inline', r.name),
      };
      if (c.req.header('if-none-match') === etag) return c.body(null, 304, head);
      const ifRange = c.req.header('if-range');
      const range = ifRange && ifRange !== etag ? null : parseRange(c.req.header('range'), size);
      if (range === false) return c.body(null, 416, { ...head, 'content-range': `bytes */${size}` });
      const { start, end } = range ?? { start: 0, end: size - 1 };
      head['content-length'] = String(end - start + 1);
      if (range) head['content-range'] = `bytes ${start}-${end}/${size}`;
      const data = c.req.method === 'HEAD' || !size ? null : (Readable.toWeb(fs.createReadStream(p, { start, end })) as ReadableStream);
      return new Response(data, { status: range ? 206 : 200, headers: head });
    });
    app.get('/api/files/:id/thumb', async (c) => {
      const r = need(c.req.param('id')); const p = stored(r); const want = Number(c.req.query('w')) || 360;
      const out = await thumb(r, p, [160, 360, 720, 1080].find((w) => w >= want) ?? 1440);
      if (!out) throw new HttpError(404, 'There is no picture for this file', 'no_thumb');
      return c.body(new Uint8Array(fs.readFileSync(out)), 200, { 'content-type': 'image/webp', 'cache-control': 'private, max-age=604800, immutable' });
    });
    app.get('/api/files/:id/text', (c) => {
      const r = need(c.req.param('id')); const p = stored(r);
      if (!isText(r.mime)) throw new HttpError(415, 'This kind of file has no text preview. Open or download it instead.', 'not_text');
      const buf = Buffer.alloc(TEXT_MAX); const fd = fs.openSync(p, 'r'); let n = 0;
      try { n = fs.readSync(fd, buf, 0, TEXT_MAX, 0); } finally { fs.closeSync(fd); }
      const truncated = (r.size ?? 0) > n;
      return c.json({ text: new TextDecoder().decode(buf.subarray(0, n), { stream: truncated }), truncated });
    });
    app.post('/api/files', cap(() => { throw tooBig(); }), async (c) => {
      const f = await form(c); const file = f.get('file'); const topic = f.get('topicId');
      if (!(file instanceof File)) throw new HttpError(400, 'Choose a file to send', 'no_file');
      const id = await upload(file, typeof topic === 'string' && ctx.topics.get(topic) ? topic : null);
      ctx.audit(c.var.device?.id ?? null, 'file.upload', id);
      return c.json(media(id));
    });
    app.post('/api/files/:id/save', async (c) => {
      const b = await body(c); const r = need(c.req.param('id'));
      if (typeof b.saved !== 'boolean') throw new HttpError(400, 'Say whether to keep this file or not', 'bad_request');
      q.save.run(b.saved ? 1 : 0, r.id, r.sha, r.url);
      return c.json(item(need(r.id)));
    });

    // The share sheet navigates here, outside /api and its device check. It needs a page back, never JSON.
    const back = (c: Context, params: Record<string, string>) => c.redirect(`/share?${new URLSearchParams(params)}`, 303);
    app.post('/share', async (c, next) => {
      if (!signedIn(c)) return back(c, { error: 'signin' });
      return next();
    }, cap((c) => back(c, { error: 'too_big' })), async (c) => {
      try {
        const f = await form(c); const ids: string[] = [];
        for (const x of f.getAll('files').slice(0, 20)) if (x instanceof File && x.size) ids.push(await upload(x, null));
        const words = [...new Set(['title', 'text', 'url'].map((k) => f.get(k)).filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()))].join('\n');
        // The text comes back as part of an address, and Node refuses addresses over 16 KB.
        let text = [...words].slice(0, 4000).join('');
        while (encodeURIComponent(text.toWellFormed()).length > 8000) text = [...text].slice(0, Math.floor([...text].length * 0.8)).join('');
        return back(c, { ids: ids.join(','), text });
      } catch (e) { return back(c, { error: e instanceof HttpError ? e.code : 'failed' }); }
    });
    const hosts = new Set([...ORIGINS].map((o) => new URL(o).host));
    const device = db.prepare('SELECT 1 FROM devices WHERE token_hash=? AND revoked_at IS NULL AND last_seen_at>?');
    /** The same rules as auth.ts: our own address, sent by the share sheet or the app itself, from a device that is signed in. */
    function signedIn(c: Context): boolean {
      const token = getCookie(c, COOKIE);
      if (!token || !hosts.has((c.req.header('host') ?? '').toLowerCase())) return false;
      if (c.req.header('sec-fetch-site') !== 'none' && !ORIGINS.has(c.req.header('origin') ?? '')) return false;
      return !!device.get(createHash('sha256').update(token).digest('hex'), Date.now() - 400 * DAY);
    }

    for (const f of fs.readdirSync(INCOMING)) { const p = path.join(INCOMING, f); if (f.startsWith('in-') && fs.statSync(p).mtimeMs < Date.now() - DAY) fs.rmSync(p, { force: true }); }
    // Hermes empties its caches after 24 h, so the index keeps topping up what the open chats did not capture.
    if (opts.index !== false) { setTimeout(() => void indexNow(ctx), 5000).unref(); setInterval(() => void indexNow(ctx), 600_000).unref(); }
  }

  return { capture, media, storedPath, picture: asPicture, pictured, handOver, register, indexNow };
}
