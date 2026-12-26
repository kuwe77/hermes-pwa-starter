import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const g = globalThis as any; const put = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
const phone = (o: object = {}) => put('navigator', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', maxTouchPoints: 5, ...o }); const desk = (o: object = {}) => put('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', maxTouchPoints: 0, ...o });
const { applePhone, copyImage, download } = await import('../src/lib/save.ts'); const { useApp } = await import('../src/lib/store.ts'); const { Viewer } = await import('../src/ui/Viewer.tsx' as string);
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
  asked = []; no('NotAllowedError'); assert.equal(await download([pic('d')]), false); assert.match(said()!, /Press Download again/); phone({ canShare: () => true, share: async () => {} }); assert.equal(await download([pic('d')]), true); assert.equal(asked.length, 1);
  assert.equal(await download([pic('gone')]), false); assert.match(said()!, /did not come through/);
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
