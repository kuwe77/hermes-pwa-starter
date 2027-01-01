import { useContext, useState } from 'react';
import { FileText, FileX, Play } from 'lucide-react';
import type { MediaItem } from '../../shared/types.ts';
import { size } from '../lib/time.ts';
import { Album, Gallery } from './Album.tsx';
import type { Shown } from './Reel.tsx';

/** The same thing, as the viewer knows it. */
export const shown = (m: MediaItem, at?: number): Shown => ({ id: m.fileId, name: m.name, mime: m.mime, kind: m.kind, at });

export function Media({ items }: { items: MediaItem[] }) {
  const [open, setOpen] = useState<MediaItem | null>(null); const album = useContext(Album);
  if (!items.length) return null;
  const pics = items.filter((m) => (m.kind === 'image' || m.kind === 'video') && !m.missing); const rest = items.filter((m) => !pics.includes(m));
  return <>
    {pics.length > 0 && <div className="shots" data-n={pics.length}>{pics.map((m) => <button key={m.fileId} className="shot" aria-label={`Open ${m.name}`} onClick={() => setOpen(m)}>{m.kind === 'image' ? <img data-file={m.fileId} src={`/api/files/${m.fileId}/thumb?w=720`} alt={m.name} loading="lazy" onError={(e) => { const i = e.currentTarget; if (!i.src.endsWith('/raw')) i.src = `/api/files/${m.fileId}/raw`; }} /> : <><video src={`/api/files/${m.fileId}/raw#t=0.1`} preload="metadata" muted playsInline /><span className="tile" style={{ position: 'absolute', inset: 0, background: 'none', boxShadow: 'none', aspectRatio: 'auto', height: '100%' }}><span className="pl"><Play size={20} fill="currentColor" /></span></span></>}</button>)}</div>}
    {rest.map((m, i) => m.missing ? <div key={i} className="doc"><FileX size={22} className="muted" /><span className="mid"><b className="clip sm">{m.name}</b><span className="xs muted">No longer on the computer</span></span></div>
      : m.kind === 'audio' ? <audio key={m.fileId} controls preload="metadata" src={`/api/files/${m.fileId}/raw`} style={{ width: '100%', maxWidth: 360 }} />
        : <button key={m.fileId} className="doc" onClick={() => setOpen(m)}><FileText size={22} color="var(--accent-ink)" /><span className="mid"><b className="clip sm">{m.name}</b><span className="xs muted">{size(m.size)}</span></span></button>)}
    {open && <Gallery file={shown(open)} near={album?.list() ?? pics.map((m) => shown(m))} topicId={album?.topicId} onClose={() => setOpen(null)} />}
  </>;
}
