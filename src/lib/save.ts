import { useEffect } from 'react';
import type { MediaItem } from '../../shared/types.ts';
import { api } from './api.ts';
import { dropLoad, loadOf, putLoad } from './far.ts';
import { attempt, toast, useApp } from './store.ts';

export interface Piece { id: string; name: string; mime: string; kind: string }
const raw = (id: string) => `/api/files/${id}/raw`;
/** iPhone and iPad; an iPad says it is a Mac. */
export const applePhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const inHand = new Map<string, Promise<File>>(); /** How much of each has come in. */ const came = new Map<string, { got: number; all: number }>(); const hear = new Set<() => void>();
function read(f: Piece) {
  const had = inHand.get(f.id); if (had) return had;
  const p = fetch(raw(f.id)).then(async (r) => { if (!r.ok) throw new Error('That file did not come through. Try again.'); return new File(await take(r, f.id), f.name, { type: f.mime || r.headers.get('content-type') || '' }); }, () => { throw new Error('No connection. Try again.'); });
  inHand.set(f.id, p); p.catch(() => inHand.delete(f.id)).finally(() => came.delete(f.id)); return p;
}
/** Read bit by bit, so it can say how far it is. The bits are handed to the browser every 4 MB, so a long video does not fill the page's own memory. */
async function take(r: Response, id: string): Promise<Blob[]> {
  if (!r.body) return [await r.blob()]; const at = { got: 0, all: Number(r.headers.get('content-length')) || NaN }; came.set(id, at); const from = r.body.getReader(); const out: Blob[] = []; let some: Uint8Array<ArrayBuffer>[] = []; let n = 0; const pack = () => { if (n) out.push(new Blob(some)); some = []; n = 0; };
  for (;;) { const { done, value } = await from.read(); if (done) break; some.push(value); n += value.length; at.got += value.length; if (n > 4e6) pack(); hear.forEach((f) => f()); } pack(); return out;
}
/** All of them together, by size. One that is here already no longer counts. */
function far(files: Piece[]) { let got = 0; let all = 0; for (const f of files) { const c = came.get(f.id); if (c) { got += c.got; all += c.all; } } return all ? Math.min(1, got / all) : NaN; }
/** An iPhone only lets a page save right after a tap, so the picture on show is fetched before anyone asks. Let go of when it is off screen. */
export function useInHand(f?: Piece | null) { const id = f?.kind === 'image' ? f.id : null; useEffect(() => { if (!id || !applePhone()) return; void read(f!).catch(() => {}); return () => { inHand.delete(id); }; }, [id]); }

/** How long one that is ready is kept for that tap. */
const WAITS = 180_000; const waits = new Map<string, ReturnType<typeof setTimeout>>();
/** Saves to the device. True once it is out of our hands, also when they changed their mind.
 *  On an iPhone a download link swaps the whole app for a file page with no way back, so there it goes through the small save sheet, which stays on top of the app. */
export async function download(files: Piece[]): Promise<boolean> {
  const many = files.length > 1 ? `${files.length} files` : files[0]?.name ?? ''; const of = files.map((f) => f.id).join();
  if (!applePhone()) {
    for (const [i, f] of files.entries()) { if (i) await new Promise((r) => setTimeout(r, 300)); const a = document.createElement('a'); a.href = `${raw(f.id)}?download=1`; a.download = f.name; document.body.append(a); a.click(); a.remove(); }
    toast(`Downloading ${many}`); return true;
  }
  const was = loadOf(of); if (was && !was.ready) return false; // it is on its way
  // What is here at once needs no words. After that the button, or a notice when the button is gone, says how far it is.
  const go = () => void download(files); let last = -1; const say = () => { const n = far(files); const step = Math.floor(n * 100); if (step === last) return; last = step; putLoad(of, { name: many, n, go }); }; const slow = setTimeout(() => { say(); hear.add(say); }, 250); const done = () => { clearTimeout(slow); hear.delete(say); dropLoad(of); }; if (was) dropLoad(of); clearTimeout(waits.get(of)); waits.delete(of);
  try {
    const got = await Promise.all(files.map(read)); done();
    if (!navigator.canShare?.({ files: got })) { toast('This phone cannot save this kind of file.', true); return false; }
    // Files only: with a title or text beside them the sheet has no Save Image.
    await navigator.share({ files: got }); if (files.length > 1 || files[0]?.kind !== 'image') for (const f of files) inHand.delete(f.id); return true;
  } catch (e) {
    done(); const n = (e as Error).name; if (n === 'AbortError') return true;
    // The fetch took longer than the tap counts for. It is here now, so the next tap works at once.
    if (n === 'NotAllowedError') { putLoad(of, { name: many, n: 1, ready: true, go }); waits.set(of, setTimeout(() => { waits.delete(of); dropLoad(of); for (const f of files) if (f.kind !== 'image') inHand.delete(f.id); }, WAITS)); } else toast((e as Error).message || 'Could not save it. Try again.', true);
    return false;
  }
}

/** Clipboards take pictures as PNG only. */
async function png(f: File): Promise<Blob> {
  if (f.type === 'image/png') return f;
  const url = URL.createObjectURL(f);
  try {
    const i = new Image(); i.src = url; await i.decode(); const w = i.naturalWidth || 1024; const h = i.naturalHeight || 1024; const s = Math.min(1, Math.sqrt(16e6 / (w * h))); // the largest canvas an iPhone draws
    const c = document.createElement('canvas'); c.width = Math.floor(w * s); c.height = Math.floor(h * s); c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No picture'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
/** The clipboard is asked at once and given the picture later: Safari refuses if anything is waited for first. */
export async function copyImage(f: Piece) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return toast('Copying images is not available here. Use Download.', true);
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': read(f).then(png) })]); toast('Image copied'); } catch { toast('Could not copy this image. Try again, or use Download.', true); } finally { if (!applePhone()) inHand.delete(f.id); }
}

const COPIED = 'copied';
/** A page may not put a video on the clipboard. On the computer Hermes runs on, that computer does it, and it can be pasted into any app.
 *  Anywhere else its name goes on the clipboard, and pasting that in a chat here adds the video itself. */
export async function copyVideo(f: Piece) {
  const keep = (size: number | null) => localStorage.setItem(COPIED, JSON.stringify({ fileId: f.id, name: f.name, mime: f.mime, kind: 'video', size } satisfies MediaItem));
  // Known beforehand: Safari only lets the clipboard be written right at the tap.
  if (useApp.getState().me?.here) {
    const r = await attempt(api<{ here: boolean; size: number }>(`/api/files/${f.id}/clipboard`, { method: 'POST' })); if (!r) return;
    if (r.here) { keep(r.size); return toast('Video copied. Paste it in any app on this computer.'); }
  }
  if (!navigator.clipboard?.writeText) return toast('Copying is not available here. Use Download.', true);
  try { await navigator.clipboard.writeText(f.name); keep(null); toast('Video copied. Paste it in a chat here. For another app, use Download.'); } catch { toast('Could not copy this video. Try again, or use Download.', true); }
}
/** The video copied last, if this is what was pasted: its name, or the very file. It is here already, so it need not go up again. */
export function pastedVideo(words: string, files: ArrayLike<File> = []): MediaItem | null {
  let m: MediaItem | null = null; try { m = JSON.parse(localStorage.getItem(COPIED) ?? 'null'); } catch { /* not ours */ } if (!m) return null;
  const same = (n: string) => n.normalize('NFC').trim() === m.name.normalize('NFC').trim(); if (!files.length) return same(words) ? m : null;
  return files.length === 1 && files[0].size === m.size && same(files[0].name) ? m : null;
}
