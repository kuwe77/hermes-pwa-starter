import { useState } from 'react';
import { Archive, BellOff, ChevronRight, Lock, NotebookPen, Phone, Pin, Plus, Search, Trash2 } from 'lucide-react';
import type { Card, Topic } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { jump } from '../lib/jump.ts';
import { go, isWide, link, usePath } from '../lib/router.ts';
import { attempt, useApp } from '../lib/store.ts';
import { when } from '../lib/time.ts';
import { CardView } from '../ui/CardView.tsx';
import { Mark } from '../ui/Mark.tsx';
import { Confirm, Empty, Sheet, Skeleton, useLoad } from '../ui/kit.tsx';
import { Wave } from '../ui/Wave.tsx';
import { holds } from '../../shared/pa.ts';
import { DesignKey } from '../designs/index.tsx';
import { LimitsKey } from '../ui/Limits.tsx';
import { doing, inCat, listed, useCats } from '../lib/chats.ts';
import { CatFoot, Cats, MoreKey, parting } from '../ui/ChatMenu.tsx';
import { GroupRow, GroupSheet } from '../ui/Group.tsx';
import { UpdateBar } from '../ui/UpdateBar.tsx';

export const asks = (c: Card) => c.source === 'question' || c.source === 'approval';
export const topicTo = (id: string) => `/t/${encodeURIComponent(id)}`;
/** Where a chat's place in a list leads. The PA's is its page, which also has the way to its chat. */
export const rowTo = (t: Pick<Topic, 'id' | 'kind'>) => (t.kind === 'pa' ? '/pa' : topicTo(t.id));
/** Whether a chat's place in a list is the page they are on. The PA's stands for its page and its chat. */
export const isHere = (t: Pick<Topic, 'id' | 'kind'>, path: string) => path.startsWith(topicTo(t.id)) || (t.kind === 'pa' && path === '/pa');
/** The chat "Hermes" means when none is named: your direct chat, or without Telegram the one you used last. */
export const front = (topics: Topic[] | null) => topics?.find((t) => t.kind === 'dm') ?? topics?.find((t) => t.kind !== 'pa') ?? null;
/** What is going on in a topic, in one line. */
export function useSays(t: Topic) { const step = useApp((s) => (t.turn === 'working' ? doing(s.turns[t.id]?.group) ?? s.turns[t.id]?.steps.at(-1)?.label : undefined)); return t.turn === 'waiting' ? 'Waiting for your answer' : t.turn === 'working' ? step ?? 'Thinking' : t.turn === 'queued' ? 'Next in line' : t.last ? (t.last.role === 'you' ? `You: ${t.last.text}` : t.last.text) : t.kind === 'pa' ? 'Nothing to suggest yet' : t.bot?.paused ? 'Paused. Turn it on to chat.' : t.bot?.role || (t.group ? t.group.members.map((m) => m.name).join(', ') : 'Nothing here yet'); }
export const Signs = ({ t }: { t: Topic }) => <>{t.lockedTo && <Lock size={14} className="muted" aria-label={`Locked to ${t.lockedTo}`} />}{t.notesOnly && <NotebookPen size={15} className="muted" aria-label="Notes only" />}{t.muted && <BellOff size={15} className="muted" aria-label="Muted" />}{t.pinned && <Pin size={15} className="muted" aria-label="Pinned" />}</>;
export { holds };
/** What is waiting on them: cards that hold Hermes up right now, and everything, most pressing first. */
export function useAsks() { const open = useApp((s) => s.open); const all = (open ?? []).filter(holds).sort((a, b) => Number(!!a.test) - Number(!!b.test) || Number(asks(b)) - Number(asks(a)) || b.createdAt - a.createdAt); return { ready: !!open, live: open?.find((c) => c.state === 'open' && asks(c)), all }; }
/** The buttons at the top of the home page, the same in every design. */
export function HomeKeys({ call = true }: { call?: boolean }) {
  return <><DesignKey /><button className="ib" aria-label="Search" onClick={() => (isWide() ? jump() : go('/search'))}><Search size={23} /></button><NewKey />{call && <CallKey />}</>;
}
export function NewKey() { const [make, setMake] = useState(false); return <><button className="ib" aria-label="New chat" onClick={() => setMake(true)}><Plus size={25} /></button>{make && <NewChat onClose={() => setMake(false)} />}</>; }
export function CallKey() { const to = useApp((s) => front(s.topics)?.id); return to ? <button className="ib" aria-label="Call Hermes" onClick={() => go(`/call/${encodeURIComponent(to)}`)}><Phone size={22} /></button> : null; }
/** Nothing to list yet: no Telegram, and no chat started here. */
export function FirstChat({ mark }: { mark?: boolean }) { const [make, setMake] = useState(false); return <><Empty mark={mark} title="No chats yet" action={<button className="btn" data-v="primary" onClick={() => setMake(true)}>Start a chat</button>}>Start one here and Hermes answers in it.</Empty>{make && <NewChat onClose={() => setMake(false)} />}</>; }
export function NewChat({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(''); const { now } = useCats(); const [group, setGroup] = useState(false); if (group) return <GroupSheet onClose={onClose} />;
  return <Sheet title="New chat" onClose={onClose}><form style={{ display: 'grid', gap: 14 }} onSubmit={async (e) => { e.preventDefault(); const t = await attempt(api<Topic>('/api/topics', { json: { name, category: now?.id } })); if (t) { onClose(); go(topicTo(t.id)); } }}><label className="f">What is it about?<input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekend plans" maxLength={60} /></label><p className="sm muted">This chat lives in this app only.</p><button className="btn" data-v="primary" disabled={!name.trim()}>Start</button></form><div className="orgroup"><GroupRow on={() => setGroup(true)} /></div></Sheet>;
}
function TopicRow({ t }: { t: Topic }) {
  const pulse = useApp((s) => s.pulses[t.id] ?? 0); const path = usePath(); const to = rowTo(t); const text = useSays(t);
  // Quiet is the normal state, so an idle row draws nothing.
  const line = t.turn === 'working' || t.turn === 'queued' ? 'working' : t.turn === 'waiting' ? 'waiting' : 'idle';
  return <div className="held" data-chat={t.id}><a className="topic" data-stop="" data-unread={t.unread > 0 || undefined} aria-current={isHere(t, path) ? 'page' : undefined} {...link(to)}><Mark id={t.id} name={t.name} /><span className="mid"><span className="ln"><span className="name clip">{t.name}</span><time>{t.last ? when(t.last.at) : ''}</time></span><span className="ln"><span className="text clip" style={t.turn === 'waiting' ? { color: 'var(--ask-ink)', fontWeight: 620 } : t.turn !== 'idle' ? { color: 'var(--accent-ink)', fontWeight: 580 } : undefined}>{text}</span><span className="side">{line !== 'idle' && <Wave state={line} pulse={pulse} />}<Signs t={t} />{t.unread > 0 && <span className="unread" aria-label={`${t.unread} new`}>{t.unread > 99 ? '99+' : t.unread}</span>}</span></span></span></a><MoreKey t={t} /></div>;
}
/** Chats they archived. Nothing shows until there is one. */
export function PutAway({ n }: { n: number }) {
  const { data, reload } = useLoad(() => api<Topic[]>('/api/topics?archived=1'), [n], 'put away'); const [open, setOpen] = useState(false); const [gone, setGone] = useState<Topic | null>(null);
  if (!data?.length) return null;
  return <><button className="btn" data-v="quiet" style={{ justifySelf: 'center' }} onClick={() => setOpen(true)}><Archive size={18} />{data.length === 1 ? '1 archived chat' : `${data.length} archived chats`}</button>
    {open && <Sheet title="Archived" onClose={() => setOpen(false)}><div className="list">{data.map((t) => <div key={t.id} className="row"><Mark id={t.id} name={t.name} small /><b className="mid"><span className="wrap2">{t.name}</span></b><button className="btn" data-s="sm" aria-label={`Bring back ${t.name}`} onClick={async () => { if (await attempt(api(`/api/topics/${encodeURIComponent(t.id)}`, { method: 'PATCH', json: { archived: false } }), `${t.name} is back`)) { if (data.length === 1) setOpen(false); reload(); } }}>Bring back</button>{(t.kind === 'app' || t.kind === 'group') && <button className="ib" aria-label={`Delete ${t.name}`} onClick={() => setGone(t)}><Trash2 size={19} /></button>}</div>)}</div></Sheet>}
    {gone && <Confirm text={parting(gone).text} yes={parting(gone).yes} danger onClose={() => setGone(null)} onYes={() => void attempt(api(`/api/topics/${encodeURIComponent(gone.id)}`, { method: 'DELETE' }), `${gone.name} deleted`).then((r) => { if (!r) return; if (data.length === 1) setOpen(false); reload(); })} />}</>;
}
export function TopicList() {
  const topics = useApp((s) => s.topics); const { live, all } = useAsks(); const { now } = useCats(); const rows = inCat(listed(topics) ?? [], now);
  // Only while Hermes is stopped and waiting right now. Older ones are in the count, so the topics stay on screen.
  const next = live ? [] : all.slice(0, 2); const n = all.length; const names = new Map(topics?.map((t) => [t.id, t.name]));
  return <section className="screen"><header className="bar" data-root=""><h1>Hermes</h1><HomeKeys /></header>
    <div className="scroll"><div className="home"><LimitsKey />
      {n > 0 && <>{live && <CardView key={live.id} card={live} showTopic />}{(next.length > 0 || n > 1) && <div className="asks">{next.map((c) => <a key={c.id} className="row" {...link(`/inbox?card=${encodeURIComponent(c.id)}`)}><span className="mid"><b className="clip">{c.title}</b><span className="sm clip">{[c.topicId && names.get(c.topicId), when(c.createdAt)].filter(Boolean).join(', ')}</span></span><ChevronRight size={18} /></a>)}{n > next.length + (live ? 1 : 0) && <a className="all" {...link('/inbox')}><span>See everything waiting on you</span><span className="count">{n}</span></a>}</div>}</>}
      {topics && <Cats />}{(!topics || rows.length > 0 || !now) && <nav className="pane" aria-label="Topics" data-walk="">{!topics ? <div style={{ padding: 16 }}><Skeleton rows={9} /></div> : rows.length ? rows.map((t) => <TopicRow key={t.id} t={t} />) : <FirstChat mark />}</nav>}{topics && <CatFoot n={rows.length} />}{topics && !now && <PutAway n={rows.length} />}
    </div></div><UpdateBar />
  </section>;
}
