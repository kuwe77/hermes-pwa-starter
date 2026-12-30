import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, Copy, Download, Share, X } from 'lucide-react';
import { api } from '../lib/api.ts';
import { applePhone, copyImage, copyVideo, download, useInHand } from '../lib/save.ts';
import { attempt, toast } from '../lib/store.ts';
import { percent } from '../lib/far.ts';
import { Ring, useFar } from './Far.tsx';
import { copy, useDialog } from './kit.tsx';
import { Markdown } from './Markdown.tsx';
import { Zoom } from './Zoom.tsx';

export function Viewer({ file, saved, onSave, onClose }: { file: { id: string; name: string; mime: string; kind: string }; saved?: boolean; onSave?: (v: boolean) => void; onClose: () => void }) {
  const raw = `/api/files/${file.id}/raw`; const html = /html/.test(file.mime); const pdf = /pdf/.test(file.mime);
  const svg = /svg/.test(file.mime); const pic = file.kind === 'image' || svg; const box = useRef<HTMLDialogElement>(null); useDialog(box, onClose); const mine = { ...file, kind: pic ? 'image' : file.kind }; useInHand(mine); const far = useFar([mine]); const video = file.kind === 'video'; const take = () => void (video ? copyVideo(mine) : copyImage(mine));
  const texty = !html && !pic && (/^text\/|json|xml|javascript|yaml|csv/.test(file.mime) || /\.(md|txt|csv|json|ya?ml|log|ts|js|py|sh|sql|css)$/i.test(file.name));
  const [text, setText] = useState<string | null>(null); const [err, setErr] = useState('');
  useEffect(() => { if (texty) api(`/api/files/${file.id}/text`).then((r) => setText(r.text + (r.truncated ? '\n\n(Cut here. Download to see the rest.)' : '')), (e) => setErr(e.message)); }, [file.id, texty]);
  async function share() { const b = await attempt(fetch(raw).then((r) => r.blob())); if (!b) return; const f = new File([b], file.name, { type: file.mime }); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }).catch(() => {}); else toast('Sharing is not available here. Use Download.', true); }
  return createPortal(<dialog ref={box} className="viewer" data-pic={pic || undefined} aria-label={file.name} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => { if ((pic || video) && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && !getSelection()?.toString()) { e.preventDefault(); if (!e.repeat) take(); } }}>
    <header><button className="ib" aria-label="Close" onClick={onClose} autoFocus><X size={24} /></button><b className="clip" style={{ flex: 1 }}>{file.name}</b>{onSave && <button className="ib" aria-label={saved ? 'Remove from saved' : 'Save'} aria-pressed={saved} onClick={() => onSave(!saved)}><Bookmark size={21} fill={saved ? 'currentColor' : 'none'} /></button>}</header>
    <div className="stage">{pic ? <Zoom label="Picture. Pinch or tap twice to zoom."><img src={raw} alt={file.name} data-svg={svg || undefined} draggable={false} /></Zoom> : video ? <video src={raw} controls playsInline autoPlay /> : file.kind === 'audio' ? <audio src={raw} controls /> : html ? <iframe src={raw} title={file.name} sandbox="allow-scripts" /> : pdf ? <iframe src={raw} title={file.name} /> : texty ? (err ? <p>{err}</p> : text === null ? <p>Opening…</p> : /\.md$/i.test(file.name) ? <div className="scroll" style={{ width: '100%', height: '100%', background: 'var(--ground)', color: 'var(--ink)', padding: 18 }}><Markdown text={text} /></div> : <pre>{text}</pre>) : <p style={{ padding: 24, textAlign: 'center' }}>No preview for this kind of file.</p>}</div>
    <footer>{texty && text && <button className="btn" onClick={async () => { if (await copy(text)) toast('Copied'); }}><Copy size={18} />Copy</button>}{(pic || video) && <button className="btn" onClick={take}><Copy size={18} />Copy</button>}{/* On an iPhone, Download opens the same sheet. */'share' in navigator && !applePhone() && <button className="btn" onClick={share}><Share size={18} />Share</button>}{pdf && <a className="btn" href={raw} target="_blank" rel="noopener">Open full</a>}<button className="btn" aria-label={!far ? 'Download' : far.ready ? 'It is ready. Tap to save' : `Downloading, ${percent(far.n)}`} data-far={far ? (far.ready ? 'ready' : '') : undefined} onClick={() => void download([mine])}>{far && !far.ready ? <Ring n={far.n} /> : <Download size={18} />}{!far ? 'Download' : far.ready ? 'Tap to save' : percent(far.n)}</button></footer>
  </dialog>, document.body);
}
