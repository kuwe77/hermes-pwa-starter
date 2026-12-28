import type { Context, Hono } from 'hono';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpError } from './cards.ts';
import { DATA_DIR } from './config.ts';
import type { Ctx, Env } from './ctx.ts';

const DAY = 86_400_000;
const RESERVE = 2048 * 1024 * 1024;
const OUT = path.join(DATA_DIR, 'clip');
/** The path is an argument, never part of the script. The second one names another clipboard, for the tests. */
const SCRIPT = "function run(a){ObjC.import('AppKit');const b=a[1]?$.NSPasteboard.pasteboardWithName(a[1]):$.NSPasteboard.generalPasteboard;b.clearContents;return b.writeObjects($([$.NSURL.fileURLWithPath(a[0])]))?'ok':'no'}";
/** Copies a file the way Finder does, so it can be pasted into any app. */
export const toClipboard = (file: string, board = '') => new Promise<boolean>((ok) => { if (process.platform !== 'darwin') return ok(false); execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', SCRIPT, file, board], { timeout: 8000 }, (e, out) => ok(!e && out.trim() === 'ok')); });

const bare = (ip: string) => ip.trim().toLowerCase().replace(/^::ffff:/, '').replace(/%.*$/, '');
/** Whether the page is open on the computer this runs on. Tailscale says in the header where a visitor comes from; without it, only a local address counts. */
export function sameComputer(forwarded: string | undefined, host: string | undefined, own = Object.values(os.networkInterfaces()).flatMap((x) => x ?? []).map((x) => x.address)): boolean {
  if (!forwarded) return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host ?? '');
  const from = bare(forwarded.split(',').at(-1)!); return !!from && own.some((x) => bare(x) === from);
}

/** What the page is told at the start, so it need not ask while someone waits for the copy. */
export const copiesHere = (c: Context<Env>, able = process.platform === 'darwin') => able && sameComputer(c.req.header('x-forwarded-for'), c.req.header('host'));

/** A page may not put a video on the clipboard, but the computer can. `here` is false when the page is open somewhere else. */
export function registerClipboard(app: Hono<Env>, ctx: Ctx, copy: (file: string) => Promise<boolean> = toClipboard, able?: boolean) {
  const sweep = () => { try { for (const d of fs.readdirSync(OUT)) { const p = path.join(OUT, d); if (fs.statSync(p).mtimeMs < Date.now() - DAY) fs.rmSync(p, { recursive: true, force: true }); } } catch { /* nothing copied yet */ } };
  sweep(); setInterval(sweep, 3_600_000).unref();
  app.post('/api/files/:id/clipboard', async (c: Context<Env>) => {
    if (!copiesHere(c, able)) return c.json({ here: false });
    const id = c.req.param('id')!; const m = ctx.files.media(id); const src = m && ctx.files.storedPath(id);
    if (!m || !src) throw new HttpError(404, 'That file is not here any more', 'no_file');
    if (m.kind !== 'video') throw new HttpError(400, 'Only videos are copied this way', 'not_video');
    fs.mkdirSync(OUT, { recursive: true, mode: 0o700 }); const size = fs.statSync(src).size; const disk = fs.statfsSync(OUT);
    if (disk.bavail * disk.bsize < RESERVE + size) throw new HttpError(507, 'This computer is almost out of disk space, so the video was not copied', 'disk_full');
    // Its own folder, so it keeps the name it has in the chat. It stays for a day: it is read when it is pasted, not now.
    const dir = fs.mkdtempSync(path.join(OUT, 'v-')); const file = path.join(dir, path.basename(m.name.replace(/[/\\]/g, '-')) || 'video.mp4');
    let here = false;
    try { await fs.promises.copyFile(src, file, fs.constants.COPYFILE_FICLONE); fs.chmodSync(file, 0o600); here = await copy(file); } finally { if (!here) fs.rmSync(dir, { recursive: true, force: true }); }
    return c.json({ here, size });
  });
}
