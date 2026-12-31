import { useEffect, useRef, useState } from 'react';
import { AudioLines, Bookmark, ChevronDown, FileText, Globe, Link2, Play, Shapes, X } from 'lucide-react';
import type { FileItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStay } from '../lib/place.ts';
import { useParam } from '../lib/router.ts';
import { calm } from '../lib/slide.ts';
import { attempt, toast, useApp } from '../lib/store.ts';
import { clock, day, dayKey, size, when } from '../lib/time.ts';
import { Mark } from '../ui/Mark.tsx';
import { Bar, Empty, keepPage, lastPage, Screen, Sheet, Skeleton, Trouble, warm } from '../ui/kit.tsx';
import { Thumb } from '../ui/Thumb.tsx';
import { Viewer } from '../ui/Viewer.tsx';
const K: [string, string][] = [['', 'All'], ['image', 'Photos'], ['video', 'Videos'], ['document', 'Documents'], ['page', 'Pages'], ['diagram', 'Diagrams'], ['link', 'Links'], ['audio', 'Audio']];
const IC = { document: FileText, page: Globe, link: Link2, audio: AudioLines, diagram: Shapes } as Record<string, typeof FileText>;
/** A list, and the question it answers. */
interface Got { items: FileItem[]; before: number | null; of: string }
/** Read before the page is opened, so that it does not open empty. */
const FIRST = '/api/files?limit=60'; export const warmFiles = () => warm(`files ${FIRST}`, () => api<Omit<Got, 'of'>>(FIRST).then((r): Got => ({ ...r, of: FIRST })));
export function Files() {
  const start = useParam('topic') ?? ''; const [kind, setKind] = useStay('files kind', ''); const [topic, setTopic] = useStay('files topic', start); const [q, setQ] = useStay('files words', ''); const [saved, setSaved] = useStay('files saved', false); const [err, setErr] = useState(''); const [open, setOpen] = useState<FileItem | null>(null); const [pick, setPick] = useState(false); const [n, setN] = useState(0); const topics = useApp((s) => s.topics);
  const url = (b?: number, limit = 60) => { const p = new URLSearchParams({ limit: String(limit) }); if (kind) p.set('kind', kind); if (topic) p.set('topicId', topic); if (q) p.set('q', q); if (saved) p.set('saved', '1'); if (b) p.set('before', String(b)); return `/api/files?${p}`; };
  // Of what is picked, the newest are often on the phone already. They show while the Mac looks for the rest.
  const here = (of: string): Got | null => { if (q || saved || (!kind && !topic)) return null; const all = lastPage<{ items: FileItem[] }>('folders') ?? lastPage<Got>(`files ${FIRST}`); const some = all?.items.filter((i) => (!topic || i.topicId === topic) && (!kind || i.kind === kind)).slice(0, 60); return some?.length ? { items: some, before: null, of } : null; };
  // The last list stands there at once, and what is new comes in behind it.
  const [got, setGot] = useStay<Got | null>('files', lastPage<Got>(`files ${url()}`)); const items = got?.items ?? null; const before = got?.before ?? null; const first = useRef(got);
  useEffect(() => { const c = new AbortController(); const of = url(); const t = setTimeout(() => {
    // Back on this page: as many as they had opened. The server gives 200 at most, so a longer list goes on where that one ends.
    const old = first.current?.of === of ? first.current : null; const was = old ? null : lastPage<Got>(`files ${of}`) ?? here(of); if (was) setGot(was); setErr(''); api<{ items: FileItem[]; before: number | null }>(url(undefined, old ? Math.min(200, Math.max(60, old.items.length)) : 60), { signal: c.signal }).then(async (r) => {
      await calm(); if (c.signal.aborted) return;
      first.current = null; if (!q) keepPage(`files ${of}`, { items: r.items, before: r.before, of } satisfies Got); const i = old && r.before ? old.items.findIndex((x) => x.id === r.items.at(-1)?.id) : -1; const below = i < 0 ? [] : old!.items.slice(i + 1); setGot({ items: [...r.items, ...below], before: below.length ? old!.before : r.before, of });
    }, (e) => { if (e.name !== 'AbortError') (first.current?.of ?? was?.of) === of ? toast(e.message, true) : setErr(e.message); }); }, q ? 250 : 0); return () => { clearTimeout(t); c.abort(); }; }, [kind, topic, q, saved, n]);
  const more = async () => { const of = got!.of; const r = await attempt(api<{ items: FileItem[]; before: number | null }>(url(before!))); if (r) setGot((x) => (x?.of === of && x.before === before ? { ...x, items: [...x.items, ...r.items.filter((i) => !x.items.some((y) => y.id === i.id))], before: r.before } : x)); };
  const groups: [string, FileItem[]][] = []; for (const i of items ?? []) { const k = dayKey(i.at); if (groups.at(-1)?.[0] !== k) groups.push([k, []]); groups.at(-1)![1].push(i); } const name = topics?.find((t) => t.id === topic)?.name;
  return <Screen lay="files" bar={<Bar title="Files" parent={/* Opened from a chat, it leads back there. */ start ? `/t/${encodeURIComponent(start)}` : undefined}><button className="ib" aria-label="Saved only" aria-pressed={saved} onClick={() => setSaved(!saved)}><Bookmark size={23} fill={saved ? 'currentColor' : 'none'} /></button></Bar>}><div className="filebar"><div style={{ display: 'flex', gap: 8 }}><input className="field" style={{ flex: 1, minWidth: 0 }} type="search" placeholder="Search files" aria-label="Search files" value={q} onChange={(e) => setQ(e.target.value)} /><button className="btn" data-v="glass" style={{ minHeight: 48, maxWidth: '48%', fontSize: 'var(--t-sm)' }} aria-label={name ? `From ${name}. Show every topic` : 'Choose a topic'} onClick={() => (topic ? setTopic('') : setPick(true))}><span className="clip">{name ?? 'Any topic'}</span>{topic ? <X size={17} style={{ flex: 'none' }} /> : <ChevronDown size={17} style={{ flex: 'none' }} />}</button></div><div className="chips">{K.map(([k, l]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div></div>
    {err ? <Trouble error={err} retry={() => setN(n + 1)} /> : !items ? <Skeleton rows={4} h={110} /> : !items.length ? <Empty title={q || kind || topic || saved ? 'No files match' : 'No files yet'}>{q || kind || topic || saved ? 'Try fewer filters.' : 'Anything you or Hermes share is kept here, even after Hermes clears its cache.'}</Empty> : groups.map(([k, l]) => <section key={k} className="sect" style={{ marginTop: 18 }}><h2 style={{ fontSize: 'var(--t-md)' }}>{day(l[0].at)}</h2><Tiles l={l} open={setOpen} /></section>)}
    {before && <button className="btn" style={{ width: '100%', marginTop: 18 }} onClick={() => void more()}>Show older</button>}
    {pick && <Sheet title="Files from" onClose={() => setPick(false)}><div className="list">{topics?.map((t) => <button key={t.id} className="row" onClick={() => { setTopic(t.id); setPick(false); }}><Mark id={t.id} name={t.name} small />{t.name}</button>)}</div></Sheet>}
    {open && <Viewer file={open} saved={open.saved} onSave={async (v) => { if (await attempt(api(`/api/files/${open.id}/save`, { json: { saved: v } }), v ? 'Saved' : 'Removed from saved')) { setOpen({ ...open, saved: v }); const mark = (x: Got | null) => x && { ...x, items: x.items.map((i) => (i.id === open.id ? { ...i, saved: v } : i)) }; setGot(mark); const at = `files ${url()}`; if (lastPage(at)) keepPage(at, mark(lastPage<Got>(at))); } }} onClose={() => setOpen(null)} />}</Screen>;
}
function Tiles({ l, open }: { l: FileItem[]; open: (f: FileItem) => void }) {
  const pics = l.filter((f) => (f.kind === 'image' || f.kind === 'video') && !f.missing); const rest = l.filter((f) => !pics.includes(f));
  return <>{pics.length > 0 && <div className="grid">{pics.map((f) => <button key={f.id} className="pic" aria-label={`${f.name}, ${f.topicName ?? ''}, ${clock(f.at)}`} onClick={() => open(f)}><span className="tile"><Thumb id={f.id} onBad={(el) => { el.style.display = 'none'; }} />{f.kind === 'video' && <span className="pl"><Play size={20} fill="currentColor" /></span>}</span><span className="cap"><b className="clip">{f.topicName ?? 'No topic'}</b><time>{clock(f.at)}</time></span></button>)}</div>}{rest.length > 0 && <div className="list docs" style={{ marginTop: pics.length ? 10 : 0 }}>{rest.map((f) => { const I = IC[f.kind] ?? FileText; const inner = <><I size={22} color="var(--accent-ink)" /><span className="mid"><b className="clip">{f.name}</b><span className="sm muted clip">{[f.missing ? 'No longer on the computer' : size(f.size), f.topicName].filter(Boolean).join(', ')}</span></span><time className="xs muted">{when(f.at)}</time></>; return f.url ? <a key={f.id} className="row" href={f.url} target="_blank" rel="noopener noreferrer">{inner}</a> : f.missing ? <div key={f.id} className="row" style={{ opacity: 0.6 }}>{inner}</div> : <button key={f.id} className="row" onClick={() => open(f)}>{inner}</button>; })}</div>}</>;
}
