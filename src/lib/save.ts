import { useEffect } from 'react';
import type { MediaItem } from '../../shared/types.ts';
import { api } from './api.ts';
import { attempt, toast, useApp } from './store.ts';

export interface Piece { id: string; name: string; mime: string; kind: string }
const raw = (id: string) => `/api/files/${id}/raw`;
/** iPhone and iPad; an iPad says it is a Mac. */
export const applePhone = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const inHand = new Map<string, Promise<File>>();
function read(f: Piece) {
  const had = inHand.get(f.id); if (had) return had;
  const p = fetch(raw(f.id)).then(async (r) => { if (!r.ok) throw new Error('That file did not come through. Try again.'); const b = await r.blob(); return new File([b], f.name, { type: f.mime || b.type }); }, () => { throw new Error('No connection. Try again.'); });
  inHand.set(f.id, p); p.catch(() => inHand.delete(f.id)); return p;
}
/** An iPhone only lets a page save right after a tap, so the picture on show is fetched before anyone asks. Let go of when it is off screen. */
export function useInHand(f?: Piece | null) { const id = f?.kind === 'image' ? f.id : null; useEffect(() => { if (!id || !applePhone()) return; void read(f!).catch(() => {}); return () => { inHand.delete(id); }; }, [id]); }

/** Saves to the device. True once it is out of our hands, also when they changed their mind.
 *  On an iPhone a download link swaps the whole app for a file page with no way back, so there it goes through the small save sheet, which stays on top of the app. */
export async function download(files: Piece[]): Promise<boolean> {
  if (!applePhone()) {
    for (const [i, f] of files.entries()) { if (i) await new Promise((r) => setTimeout(r, 300)); const a = document.createElement('a'); a.href = `${raw(f.id)}?download=1`; a.download = f.name; document.body.append(a); a.click(); a.remove(); }
    return true;
  }
  const slow = setTimeout(() => toast('Getting it ready'), 500);
  try {
    const got = await Promise.all(files.map(read)); clearTimeout(slow);
    if (!navigator.canShare?.({ files: got })) { toast('This phone cannot save this kind of file.', true); return false; }
    // Files only: with a title or text beside them the sheet has no Save Image.
    await navigator.share({ files: got }); if (files.length > 1 || files[0]?.kind !== 'image') for (const f of files) inHand.delete(f.id); return true;
  } catch (e) {
    clearTimeout(slow); const n = (e as Error).name; if (n === 'AbortError') return true;
    // The fetch took longer than the tap counts for. It is here now, so the next tap works at once.
    if (n === 'NotAllowedError') toast('It is ready. Press Download again.'); else toast((e as Error).message || 'Could not save it. Try again.', true);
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
