import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Check, ChevronRight, Users } from 'lucide-react';
import type { GroupMember, GroupSetup, Topic } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { stepInto, useCats } from '../lib/chats.ts';
import { link } from '../lib/router.ts';
import { attempt, useApp } from '../lib/store.ts';
import { Tiny } from './Mark.tsx';
import { Empty, Sheet, Skeleton, Trouble, useLoad } from './kit.tsx';
import { Wave } from './Wave.tsx';

const E = encodeURIComponent; const MOST = 6; const NONE: GroupMember[] = [];
const names = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** Why there is nothing to pick yet, and what to do about it. */
const WHY = { old: ['Update Hermes to use groups', 'This Hermes is from before bots could talk to each other.'], off: ['Restart Hermes to use groups', 'Hermes has groups, but that part of it is not running.'], wait: ['Hermes is not answering', 'Try again in a moment.'] } as const;

/** Makes a group, or changes who is in `t`. */
export function GroupSheet({ t, onClose }: { t?: Topic; onClose: () => void }) {
  const { data, error, reload } = useLoad(() => api<GroupSetup>('/api/groups'), []); const { now } = useCats(); const tried = useRef({ id: '', of: '' }); const [name, setName] = useState(''); const [busy, setBusy] = useState(false);
  const had = t?.group?.members.map((m) => m.id) ?? []; const [on, setOn] = useState<string[]>(had); const bots = data?.bots ?? []; const picked = on.map((i) => bots.find((b) => b.id === i)).filter((b) => !!b); const free = bots.filter((b) => b.can || had.includes(b.id));
  const flip = (b: string) => setOn((l) => (l.includes(b) ? l.filter((x) => x !== b) : [...l, b])); /* One that is no longer in Hermes has no row here, and leaves with the next save. */ const same = picked.length === had.length && picked.every((b) => had.includes(b.id)); const lost = t?.group?.members.filter((m) => !!data && !bots.some((b) => b.id === m.id)) ?? [];
  const save = async () => {
    setBusy(true); const ids = picked.map((b) => b.bot);
    // The same id only for the very same group: Hermes then gives back the first one if just the answer was lost.
    const of = JSON.stringify([name, ids]); if (tried.current.of !== of) tried.current = { id: crypto.randomUUID(), of }; const { id } = tried.current;
    const r = await attempt(t ? api<Topic>(`/api/topics/${E(t.id)}/members`, { method: 'PUT', json: { bots: ids } }) : api<Topic>('/api/groups', { json: { id, bots: ids, name, category: now?.id } }));
    setBusy(false); if (!r) return; onClose(); if (!t) void stepInto(r.id);
  };
  const title = t ? `Who is in ${t.name}` : 'New group'; const why = data?.why && WHY[data.why];
  if (!data) return <Sheet title={title} onClose={onClose}>{error ? <Trouble error={error} retry={reload} /> : <Skeleton rows={5} h={52} />}</Sheet>;
  if (why || free.length < 2) return <Sheet title={title} onClose={onClose}><Empty title={why ? why[0] : 'Add another bot first'} action={<button className="btn" onClick={reload}>Check again</button>}>{why ? why[1] : 'A group needs at least two bots that are on. Ask Hermes to make one, then come back here.'}</Empty></Sheet>;
  return <Sheet title={title} onClose={onClose}>
    {!t && <label className="f groupname">Group name<input className="field" value={name} maxLength={60} placeholder={names(picked.map((b) => b.name)) || 'Named after who is in it'} onChange={(e) => setName(e.target.value)} /></label>}
    <div className="list picklist" role="group" aria-label="Bots">{bots.map((b) => { const yes = on.includes(b.id); const no = !yes && ((!b.can && !had.includes(b.id)) || picked.length >= MOST); return <button key={b.id} type="button" role="checkbox" aria-checked={yes} className="row" disabled={no} onClick={() => flip(b.id)}><Tiny id={b.id} name={b.name} size={38} /><span className="mid"><b className="clip">{b.name}</b><span className="sm muted clip">{b.paused ? 'Paused' : !b.can ? 'Cannot join right now' : b.role}</span></span><span className="tick" aria-hidden="true">{yes && <Check size={16} strokeWidth={2.6} />}</span></button>; })}</div>
    {lost.length > 0 && <p className="sm muted">{names(lost.map((m) => m.name))} {lost.length > 1 ? 'are' : 'is'} no longer in Hermes and will be removed.</p>}
    <div className="pickdone"><button className="btn" data-v="primary" disabled={busy || picked.length < 2 || (!!t && same)} onClick={() => void save()}>{busy ? 'One moment' : t ? 'Save' : picked.length < 2 ? 'Pick at least two bots' : `Create with ${picked.length} bots`}</button></div>
  </Sheet>;
}
/** In the sheet for a new chat. */
export const GroupRow = ({ on }: { on: () => void }) => <div className="list"><button type="button" className="row" onClick={on}><Users size={22} color="var(--accent-ink)" /><span className="mid"><b>New group</b><span className="sm muted">Several bots that talk to each other</span></span><ChevronRight size={20} className="muted" /></button></div>;

/** Who is in it, in what is known about the chat. */
export function Members({ t }: { t: Topic }) {
  const [edit, setEdit] = useState(false); const all = t.group?.members ?? NONE;
  return <div><h3 style={{ marginBottom: 8 }}>In this group</h3><div className="list">{all.map((m) => m.gone ? <div key={m.id} className="row"><Tiny id={m.id} name={m.name} size={34} /><span className="mid"><b className="clip">{m.name}</b><span className="sm muted">No longer in Hermes</span></span></div> : <a key={m.id} className="row" {...link(`/t/${E(m.id)}`)}><Tiny id={m.id} name={m.name} size={34} /><span className="mid"><b className="clip">{m.name}</b>{m.paused && <span className="sm muted">Paused, does not answer</span>}</span><ChevronRight size={20} className="muted" /></a>)}<button className="row" onClick={() => setEdit(true)}><Users size={21} color="var(--accent-ink)" /><span className="mid">Add or remove bots</span></button></div>{edit && <GroupSheet t={t} onClose={() => setEdit(false)} />}</div>;
}

export const By = ({ id, name }: { id: string; name: string }) => <span className="byline">{id && <Tiny id={id} name={name} size={26} />}<b>{name}</b></span>;
/** Where the next answer will stand: whose it is. What they are doing is in the line above the message box. */
export function Ahead({ id }: { id: string }) {
  const g = useApp((s) => s.turns[id]?.group); const wait = useApp((s) => s.turns[id]?.state === 'waiting'); if (!g?.who.length) return null;
  return <div className="ahead">{g.who.map((w) => <span key={w.id} className="byline"><Tiny id={w.id} name={w.name} size={38} busy={!wait} /><b>{w.name}</b><Wave state={wait ? 'waiting' : 'working'} pulse={0} /></span>)}</div>;
}
/** When they stopped by themselves and the owner can move them on. */
export function Onward({ id }: { id: string }) {
  const t = useApp((s) => s.turns[id]); const g = t?.group; const [busy, setBusy] = useState(false); const run = async (path: string, json: object) => { setBusy(true); await attempt(api(`/api/topics/${E(id)}/${path}`, { json })); setBusy(false); };
  if (g?.stuck.length) { const s = g.stuck[0]; return <div className="status" role="status"><span className="clip">{s.name} got stuck</span>{s.skip && <button className="btn" data-v="quiet" data-s="sm" disabled={busy} onClick={() => void run('again', { task: s.task, skip: true })}>Skip</button>}{s.again && <button className="btn" data-s="sm" disabled={busy} onClick={() => void run('again', { task: s.task })}>Try again</button>}{g.rest && t!.state === 'idle' && <button className="btn" data-s="sm" disabled={busy} onClick={() => void run('continue', {})}>Go on</button>}</div>; }
  if (!g?.rest || t!.state !== 'idle') return null;
  return <div className="status" role="status"><span className="clip">They paused here</span><button className="btn" data-s="sm" disabled={busy} onClick={() => void run('continue', {})}>Let them go on</button></div>;
}

const exact = (m: GroupMember, w: string) => m.name.toLowerCase() === w || m.handle.toLowerCase() === w;
/** After an @, the bots that fit what is typed. Enter or Tab takes the first one. */
export function useCalls(members: GroupMember[] | undefined, text: string, area: RefObject<HTMLTextAreaElement | null>, set: (text: string) => void) {
  const [caret, setCaret] = useState(0); const [at, setAt] = useState(0); const [shut, setShut] = useState('');
  const word = members ? text.slice(0, caret).match(/(?:^|[\s(])@([\p{L}\p{N} ._-]{0,40})$/u)?.[1] : undefined; const fits = useMemo(() => { const w = word?.toLowerCase(); return w === undefined ? NONE : /* Written out with a space after it: that one is meant, not a longer name. */ /\s$/.test(w) && members?.some((m) => exact(m, w.trim())) ? NONE : (members ?? NONE).filter((m) => !m.paused && !m.gone && (m.name.toLowerCase().startsWith(w) || m.handle.toLowerCase().startsWith(w))).sort((a, b) => Number(exact(b, w)) - Number(exact(a, w))); }, [word, members]); const open = shut === text ? NONE : fits;
  useEffect(() => setAt(0), [word]); useEffect(() => { document.getElementById(`call-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at]); const see = () => setCaret(area.current?.selectionStart ?? 0);
  const take = (m: GroupMember) => { const from = caret - word!.length - 1; const twin = members!.some((x) => x.id !== m.id && exact(x, m.name.toLowerCase())); const head = `${text.slice(0, from)}@${twin ? m.handle : m.name} `; const next = head + text.slice(caret).replace(/^ /, ''); setShut(next); flushSync(() => set(next)); const a = area.current; if (a) { a.focus(); a.setSelectionRange(head.length, head.length); } setCaret(head.length); };
  /** True when the key was for the list. */
  const key = (e: KeyboardEvent) => {
    if (!open.length || e.nativeEvent.isComposing) return false; const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by) setAt((at + by + open.length) % open.length); else if (e.key === 'Enter' || e.key === 'Tab') take(open[at] ?? open[0]); else if (e.key === 'Escape') setShut(text); else return false; e.preventDefault(); return true;
  };
  const list = open.length > 0 && <div className="calls" id="calls" role="listbox" aria-label="Ask only">{open.map((m, i) => <button key={m.id} type="button" id={`call-${i}`} role="option" aria-selected={i === at} className="row" onPointerDown={(e) => e.preventDefault()} onClick={() => take(m)}><Tiny id={m.id} name={m.name} size={30} /><span className="mid clip">{m.name}</span></button>)}</div>;
  return { list, key, see, aria: open.length ? { 'aria-controls': 'calls', 'aria-activedescendant': `call-${at}` } : {} };
}
