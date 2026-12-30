import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const g = globalThis as any; const put = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
const phone = (o: object = {}) => put('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', maxTouchPoints: 5, ...o }); const desk = (o: object = {}) => put('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0, ...o });
const { applePhone, copyImage, copyVideo, download, pastedVideo } = await import('../src/lib/save.ts'); const { useLoads, watchLoad } = await import('../src/lib/far.ts'); const { useApp } = await import('../src/lib/store.ts'); const { Viewer } = await import('../src/ui/Viewer.tsx' as string);
const said = () => useApp.getState().toasts.at(-1)?.text; const pic = (id: string, mime = 'image/png') => ({ id, name: `${id}.png`, mime, kind: 'image' }); let asked: string[] = [];
put('fetch', async (u: string) => { asked.push(u); return u.includes('gone') ? new Response('{}', { status: 404 }) : new Response('x'); });
let links: { href: string; download: string }[] = []; g.document.createElement = () => { const a = { href: '', download: '', click() { links.push(a); }, remove() {} }; return a; }; g.document.body = { append() {} };

test('an iPhone never follows a download link: the files go to the save sheet, with nothing beside them', async () => {
  const got: any[] = []; phone({ canShare: () => true, share: async (d: any) => { got.push(d); } }); assert.equal(applePhone(), true);
  assert.equal(await download([pic('a'), pic('b')]), true); assert.deepEqual(Object.keys(got[0]), ['files']); assert.deepEqual(got[0].files.map((f: File) => [f.name, f.type]), [['a.png', 'image/png'], ['b.png', 'image/png']]);
  phone({ canShare: () => false }); assert.equal(await download([pic('a')]), false); assert.equal(links.length, 0);
});
test('changing your mind is not an error; a tap that ran out asks for one more and does not fetch again', async () => {
  const no = (name: string) => phone({ canShare: () => true, share: async () => { throw Object.assign(new Error('x'), { name }); } }); const was = useApp.getState().toasts.length;
  no('AbortError'); assert.equal(await download([pic('c')]), true); assert.equal(useApp.getState().toasts.length, was);
  asked = []; no('NotAllowedError'); assert.equal(await download([pic('d')]), false); const [w] = useLoads.getState().loads; assert.deepEqual([w.name, w.ready], ['d.png', true]); phone({ canShare: () => true, share: async () => {} }); assert.equal(await download([pic('d')]), true); assert.equal(asked.length, 1); assert.equal(useLoads.getState().loads.length, 0);
  assert.equal(await download([pic('gone')]), false); assert.match(said()!, /did not come through/);
});
test('a long video says how far it is, a second press does not start it again, and it ends clean', async () => {
  const before = g.fetch; let more: (n: number) => void = () => {}; let end = () => {}; let asks = 0; put('fetch', async () => { asks++; return new Response(new ReadableStream({ start(c) { more = (n) => c.enqueue(new Uint8Array(n)); end = () => c.close(); } }), { headers: { 'content-length': '10000000' } }); });
  const film = { id: 'long', name: 'long.mp4', mime: 'video/mp4', kind: 'video' }; let size = 0; phone({ canShare: () => true, share: async (d: any) => { size = d.files[0].size; } }); const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)); const now = () => useLoads.getState().loads[0];
  const p = download([film]); await wait(20); assert.equal(now(), undefined, 'one that is here at once says nothing'); more(5_000_000); await wait(280); assert.equal(now().n, 0.5); more(2_500_000); await wait(20); assert.equal(now().n, 0.75); assert.equal(await download([film]), false); assert.equal(asks, 1);
  const off = watchLoad('long'); assert.equal(useLoads.getState().seen.long, 1); off(); assert.equal(useLoads.getState().seen.long, 0);
  more(2_500_000); end(); assert.equal(await p, true); assert.equal(size, 10_000_000); assert.equal(now(), undefined); put('fetch', before);
});
test('everywhere else it is a plain download, and an iPad that says it is a Mac is still an iPad', async () => {
  desk(); assert.equal(applePhone(), false); assert.equal(await download([pic('a'), pic('b')]), true); assert.deepEqual(links.map((l) => [l.href, l.download]), [['/api/files/a/raw?download=1', 'a.png'], ['/api/files/b/raw?download=1', 'b.png']]);
  desk({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }); assert.equal(applePhone(), false); phone({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }); assert.equal(applePhone(), true);
});
test('copying asks for the clipboard at once and hands the picture over later', async () => {
  put('ClipboardItem', class { d: any; constructor(d: any) { this.d = d; } }); let item: any; let now = false; phone({ clipboard: { write: async ([i]: any[]) => { now = true; item = i; await i.d['image/png']; } } });
  const p = copyImage(pic('e')); assert.equal(now, true, 'before anything is waited for'); await p; assert.equal((await item.d['image/png']).type, 'image/png'); assert.equal(said(), 'Image copied');
  phone(); await copyImage(pic('e')); assert.match(said()!, /Use Download/);
});
test('a picture has Copy and one Download on an iPhone; Share stays elsewhere', () => {
  const file = { id: 'f', name: 'f.png', mime: 'image/png', kind: 'image' }; const see = () => renderToStaticMarkup(h(Viewer, { file, onClose() {} })).replace(/.*<footer>/s, '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/);
  phone({ share: async () => {} }); assert.deepEqual(see(), ['Copy', 'Download']); desk({ share: async () => {} }); assert.deepEqual(see(), ['Copy', 'Share', 'Download']);
});
test('a video is copied by the computer when the page is open there, and by name anywhere else', async () => {
  const film = { id: 'v1', name: 'wrap é.mp4', mime: 'video/mp4', kind: 'video' }; const words: string[] = []; const clipboard = { writeText: (t: string) => { words.push(t); return Promise.resolve(); } }; const before = g.fetch; let answer = () => Response.json({ here: true, size: 3 }); let posts: string[] = []; const at = (here: boolean) => useApp.setState({ me: { here } as any });
  put('fetch', async (u: string, o: any) => { posts.push(`${o?.method} ${u}`); return answer(); }); desk({ clipboard });
  at(true); await copyVideo(film); assert.deepEqual(posts, ['POST /api/files/v1/clipboard']); assert.equal(words.length, 0, 'the video must not be replaced by its name'); assert.match(said()!, /any app on this computer/);
  const file = (name: string, text: string) => new File([text], name); assert.equal(pastedVideo('', [file('wrap é.mp4'.normalize('NFD'), 'abc')])?.fileId, 'v1'); for (const other of [[file('wrap é.mp4', 'abcd')], [file('x.mp4', 'abc')], [file('wrap é.mp4', 'abc'), file('b', 'b')]]) assert.equal(pastedVideo('wrap é.mp4', other), null);
  answer = () => Response.json({ here: false, size: 3 }); await copyVideo(film); assert.deepEqual(words, [film.name]); assert.match(said()!, /Paste it in a chat here/);
  posts = []; at(false); const p = copyVideo(film); assert.equal(words.length, 2, 'at the tap, before anything is waited for'); await p; assert.equal(posts.length, 0); assert.equal(pastedVideo(` ${film.name}\n`)?.fileId, 'v1'); assert.equal(pastedVideo(`${film.name} is nice`), null); assert.equal(pastedVideo('', [file(film.name, 'abc')]), null);
  localStorage.removeItem('copied'); at(true); answer = () => Response.json({ error: 'That file is not here any more' }, { status: 404 }); await copyVideo(film); assert.match(said()!, /not here any more/); assert.equal(words.length, 2); assert.equal(localStorage.getItem('copied'), null);
  put('fetch', before); useApp.setState({ me: null });
});
test('a video has Copy too', () => {
  desk({ share: async () => {} }); const out = renderToStaticMarkup(h(Viewer, { file: { id: 'v', name: 'v.mp4', mime: 'video/mp4', kind: 'video' }, onClose() {} })); assert.deepEqual(out.replace(/.*<footer>/s, '').replace(/<[^>]+>/g, ' ').trim().split(/\s+/), ['Copy', 'Share', 'Download']);
});
