import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ArrowLeft, ArrowRight, Bell, BellOff, Check, ChevronLeft, ChevronRight, CircleStop, Folder, FolderPlus, Info, ListChecks, Mail, MailOpen, MoreHorizontal, Pencil, Pin, PinOff, Plus, Trash2, type LucideIcon } from 'lucide-react';
import type { Category, Topic } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { ask, change, leaveChat, listed, openCat, stays, useAsked, useCats, whoIn, type Part, type Spot } from '../lib/chats.ts';
import { watchHolds } from '../lib/hold.ts';
import { go } from '../lib/router.ts';
import { attempt, toast, useApp } from '../lib/store.ts';
import { Mark } from './Mark.tsx';
import { Confirm, Empty, offer, Sheet, useDialog } from './kit.tsx';

const E = encodeURIComponent;
/** The same options without a right click: shows on the row under the mouse, and for the keyboard and a screen reader always. */
export const MoreKey = ({ t }: { t: Topic }) => <button type="button" className="morekey" aria-label={`Options for ${t.name}`} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); ask({ chat: t.id, part: 'menu', at: { x: r.right, y: r.bottom + 4, right: true } }); }}><MoreHorizontal size={18} /></button>;

/** A small menu where the mouse is, kept inside the window. */
function Pop({ at, label, onClose, children }: { at: Spot; label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null); useDialog(ref, onClose);
  useLayoutEffect(() => { const d = ref.current; if (!d) return; const fit = () => { const w = d.offsetWidth; const h = d.offsetHeight; d.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, at.right ? at.x - w : at.x))}px`; d.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, at.y))}px`; }; fit(); const o = new ResizeObserver(fit); o.observe(d); addEventListener('resize', onClose); return () => { o.disconnect(); removeEventListener('resize', onClose); }; }, [at]);
  return createPortal(<dialog ref={ref} className="sheet pop" aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }} onContextMenu={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }} onClick={(e) => { if (e.target === ref.current) onClose(); }}><div className="scroll">{children}</div></dialog>, document.body);
}
const Frame = ({ at, title, onClose, children }: { at?: Spot; title: string; onClose: () => void; children: ReactNode }) => (at ? <Pop at={at} label={title} onClose={onClose}>{children}</Pop> : <Sheet title={title} onClose={onClose}>{children}</Sheet>);
/** Up and down walk through the choices. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')]; if (!all.length || (e.target as Element).matches('input')) return;
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); all[e.key === 'Home' ? 0 : all.length - 1].focus(); return; } if (!by) return;
  e.preventDefault(); all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].focus();
}
const Menu = ({ label, children }: { label: string; children: ReactNode }) => <div className="list opts" role="menu" aria-label={label} onKeyDown={walk}>{children}</div>;
const Opt = ({ icon: I, children, hint, on, bad, more, off }: { icon: LucideIcon; children: ReactNode; hint?: string; on: () => void; bad?: boolean; more?: boolean; off?: boolean }) => <button type="button" role="menuitem" className="row" data-bad={bad || undefined} disabled={off} onClick={on}><I size={20} strokeWidth={1.9} /><span className="mid clip">{children}</span>{hint && <span className="sm muted clip">{hint}</span>}{more && <ChevronRight size={18} className="muted" />}</button>;
function Naming({ label, start = '', yes, onSave }: { label: string; start?: string; yes: string; onSave: (name: string) => Promise<unknown> | void }) {
  const [name, setName] = useState(start); const [busy, setBusy] = useState(false); const box = useRef<HTMLInputElement>(null); useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  return <form className="naming" onSubmit={async (e) => { e.preventDefault(); if (!name.trim() || busy) return; setBusy(true); await onSave(name.trim()); setBusy(false); }}><label className="f">{label}<input ref={box} className="field" value={name} maxLength={label === 'Category name' ? 30 : 60} enterKeyHint="done" onChange={(e) => setName(e.target.value)} /></label><button className="btn" data-v="primary" disabled={busy || !name.trim() || name.trim() === start}>{yes}</button></form>;
}
const make = (name: string) => attempt(api<Category>('/api/categories', { json: { name } }));
/** The settings frame from the computer brings the new list too, but they should not have to wait for it. */
const known = (c: Category) => useApp.setState((s) => (s.me && !s.me.settings.categories?.some((x) => x.id === c.id) ? { me: { ...s.me, settings: { ...s.me.settings, categories: [...(s.me.settings.categories ?? []), c] } } } : {}));

/** What deleting means differs: a chat of this app goes for good, one of Telegram's only leaves this list. */
export function parting(t: Topic): { word: string; text: string; yes: string } {
  const kept = t.kind === 'app' || t.kind === 'bot';
  return kept ? { word: t.kind === 'bot' ? 'Delete conversation' : 'Delete', text: t.kind === 'bot' ? `Your whole conversation with ${t.name} is deleted for good, in Hermes too. ${t.name} itself stays, and you can start again any time.` : `${t.name} and every message in it are deleted for good, in Hermes too.`, yes: t.kind === 'bot' ? 'Delete conversation' : 'Delete chat' }
    : { word: 'Remove from list', text: `${t.name} leaves this app. Telegram and Hermes keep everything, and it comes back here with the next message.`, yes: 'Remove from list' };
}
export async function archive(t: Topic) { leaveChat(t.id); if (await change(t.id, { archived: true })) offer(`${t.name} is archived`, 'Undo', () => void change(t.id, { archived: false })); }
async function remove(t: Topic) {
  const soft = t.kind === 'topic'; const r = await attempt(api(`/api/topics/${E(t.id)}`, { method: 'DELETE' })); if (!r) return; leaveChat(t.id);
  if (soft) offer(`${t.name} is off the list`, 'Undo', () => void change(t.id, { archived: false })); else toast(t.kind === 'bot' ? `Conversation with ${t.name} deleted` : `${t.name} deleted`);
}

function Options({ t, part: first, at, onClose }: { t: Topic; part: Part; at?: Spot; onClose: () => void }) {
  const [part, setPart] = useState<Part | 'new'>(first); const { cats } = useCats(); const mine = cats.find((c) => c.id === t.category); const out = parting(t); const did = (run: () => unknown) => () => { onClose(); void run(); };
  const into = (c: Category | null) => { onClose(); void change(t.id, { category: c?.id ?? null }, c ? `${t.name} is in ${c.name}` : `${t.name} is out of ${mine?.name ?? 'its category'}`); };
  if (part === 'delete') return <Confirm text={out.text} yes={out.yes} danger onClose={onClose} onYes={() => void remove(t)} />;
  const back = first === 'menu' && <button type="button" className="optback" onClick={() => setPart(part === 'new' && cats.length ? 'category' : 'menu')}><ChevronLeft size={18} />{part === 'rename' ? 'Rename' : part === 'new' ? 'New category' : 'Category'}</button>;
  if (part === 'rename') return <Frame at={at} title={first === 'menu' ? t.name : 'Rename'} onClose={onClose}>{back}<Naming label="Name in this app" start={t.name} yes="Save" onSave={async (name) => { if (await change(t.id, { name })) onClose(); }} /></Frame>;
  if (part === 'new' || (part === 'category' && !cats.length)) return <Frame at={at} title={first === 'menu' ? t.name : 'New category'} onClose={onClose}>{back}<Naming label="Category name" yes={`Create and add ${t.name}`} onSave={async (name) => { const c = await make(name); if (c) { known(c); into(c); } }} /></Frame>;
  if (part === 'category') return <Frame at={at} title={first === 'menu' ? t.name : 'Category'} onClose={onClose}>{back}<Menu label="Category">{cats.map((c) => <button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === t.category} className="row" onClick={() => into(c.id === t.category ? null : c)}><Folder size={20} strokeWidth={1.9} /><span className="mid clip">{c.name}</span>{c.id === t.category && <Check size={19} color="var(--accent-ink)" />}</button>)}<Opt icon={Plus} on={() => setPart('new')}>New category</Opt>{mine && <Opt icon={FolderPlus} on={() => into(null)}>{`Take out of ${mine.name}`}</Opt>}</Menu></Frame>;
  return <Frame at={at} title={t.name} onClose={onClose}><Menu label={`Options for ${t.name}`}>
    <Opt icon={t.pinned ? PinOff : Pin} on={did(() => change(t.id, { pinned: !t.pinned }))}>{t.pinned ? 'Unpin' : 'Pin to top'}</Opt>
    <Opt icon={Folder} hint={mine?.name} more on={() => setPart('category')}>{mine ? 'Category' : 'Add to category'}</Opt>
    <Opt icon={t.unread ? MailOpen : Mail} on={did(() => change(t.id, { unread: !t.unread }))}>{t.unread ? 'Mark as read' : 'Mark as unread'}</Opt>
    <Opt icon={t.muted ? Bell : BellOff} on={did(() => change(t.id, { muted: !t.muted }))}>{t.muted ? 'Unmute' : 'Mute'}</Opt>
    {(t.turn === 'working' || t.turn === 'waiting') && <Opt icon={CircleStop} on={did(() => attempt(api(`/api/topics/${E(t.id)}/stop`, { method: 'POST' }), `${whoIn(t)} was told to stop`))}>Stop what it is doing</Opt>}
    {!stays(t) && <Opt icon={Pencil} on={() => setPart('rename')}>Rename</Opt>}
    {t.kind === 'bot' && t.bot && <Opt icon={Info} on={did(() => go(`/bots/${E(t.bot!.id)}`))}>About this bot</Opt>}
    {!stays(t) && <><Opt icon={Archive} on={did(() => (t.away ? change(t.id, { archived: false }) : archive(t)))}>{t.away ? 'Bring back' : 'Archive'}</Opt>{(t.kind !== 'bot' || t.sessionId) && <Opt icon={Trash2} bad on={() => setPart('delete')}>{out.word}</Opt>}</>}
  </Menu></Frame>;
}

/** Tick every chat and bot that belongs here. */
function Choose({ cat, onClose }: { cat: Category; onClose: () => void }) {
  const topics = useApp((s) => s.topics); const { cats } = useCats(); const all = listed(topics)?.filter((t) => t.kind !== 'pa') ?? [];
  // In the order they stood in when it opened, so nothing moves under a finger.
  const [order] = useState(() => [...all].sort((a, b) => Number(b.category === cat.id) - Number(a.category === cat.id)).map((t) => t.id)); const rows = order.map((id) => all.find((t) => t.id === id)).filter((t) => !!t);
  return <Sheet title={`Chats in ${cat.name}`} onClose={onClose}>{rows.length ? <div className="list picklist">{rows.map((t) => { const on = t.category === cat.id; const other = !on && cats.find((c) => c.id === t.category); return <button key={t.id} type="button" role="checkbox" aria-checked={on} className="row" onClick={() => void change(t.id, { category: on ? null : cat.id })}><Mark id={t.id} name={t.name} small /><span className="mid clip">{t.name}</span>{other && <span className="sm muted clip">In {other.name}</span>}<span className="tick" aria-hidden="true">{on && <Check size={16} strokeWidth={2.6} />}</span></button>; })}</div> : <Empty title="No chats yet">Start one first.</Empty>}<div className="pickdone"><button className="btn" data-v="primary" onClick={onClose}>Done</button></div></Sheet>;
}
function CatOptions({ cat, at, onClose }: { cat: Category; at?: Spot; onClose: () => void }) {
  const { cats } = useCats(); const [part, setPart] = useState<'menu' | 'rename' | 'choose' | 'delete'>('menu'); const i = cats.findIndex((c) => c.id === cat.id); const move = (to: number) => { onClose(); void attempt(api(`/api/categories/${E(cat.id)}`, { method: 'PATCH', json: { to } })); };
  if (part === 'choose') return <Choose cat={cat} onClose={onClose} />;
  if (part === 'delete') return <Confirm text={`The category ${cat.name} goes. The chats in it stay where they are.`} yes="Delete category" danger onClose={onClose} onYes={() => { openCat(''); void attempt(api(`/api/categories/${E(cat.id)}`, { method: 'DELETE' }), `${cat.name} deleted`); }} />;
  if (part === 'rename') return <Frame at={at} title="Rename category" onClose={onClose}><Naming label="Category name" start={cat.name} yes="Save" onSave={async (name) => { if (await attempt(api(`/api/categories/${E(cat.id)}`, { method: 'PATCH', json: { name } }))) onClose(); }} /></Frame>;
  return <Frame at={at} title={cat.name} onClose={onClose}><Menu label={`Options for ${cat.name}`}><Opt icon={ListChecks} on={() => setPart('choose')}>Choose chats</Opt><Opt icon={Pencil} on={() => setPart('rename')}>Rename</Opt>{i > 0 && <Opt icon={ArrowLeft} on={() => move(i - 1)}>Move left</Opt>}{i < cats.length - 1 && <Opt icon={ArrowRight} on={() => move(i + 1)}>Move right</Opt>}<Opt icon={Trash2} bad on={() => setPart('delete')}>Delete category</Opt></Menu></Frame>;
}
/** A name first, then straight on to what goes in it. */
function NewCat({ onClose }: { onClose: () => void }) {
  const [made, setMade] = useState<Category | null>(null); if (made) return <Choose cat={made} onClose={onClose} />;
  return <Sheet title="New category" onClose={onClose}><Naming label="Category name" yes="Next" onSave={async (name) => { const c = await make(name); if (c) { known(c); openCat(c.id); setMade(c); } }} /><p className="sm muted" style={{ marginTop: 12 }}>Then choose the chats and bots that go in it.</p></Sheet>;
}
/** Everything that can be asked about a chat or a category, wherever its row stands. One for the whole app. */
export function ChatMenu() {
  useEffect(() => watchHolds(), []); const { now, n } = useAsked(); const topics = useApp((s) => s.topics); const { cats } = useCats(); const close = () => ask(null); if (!now) return null;
  if ('newCat' in now) return <NewCat key={n} onClose={close} />; if ('cat' in now) { const c = cats.find((x) => x.id === now.cat); return c ? <CatOptions key={n} cat={c} at={now.at} onClose={close} /> : null; }
  const t = topics?.find((x) => x.id === now.chat); return t ? <Options key={n} t={t} part={now.part} at={now.at} onClose={close} /> : null;
}

/** The categories as things to tap, for a row of any shape. */
export function CatKeys({ cls, onPick, off }: { cls?: string; onPick?: () => void; /** Something else is showing, so none of them is on. */ off?: boolean }) {
  const { cats, now, fresh } = useCats(); const mine = useRef<HTMLButtonElement>(null); const on1 = off ? '' : now?.id ?? '';
  useEffect(() => { const b = mine.current; const row = b?.parentElement; if (!b || !row || row.scrollWidth <= row.clientWidth) return; const r = row.getBoundingClientRect(); const x = b.getBoundingClientRect(); if (x.left < r.left || x.right > r.right) row.scrollTo({ left: row.scrollLeft + x.left - r.left - (r.width - x.width) / 2, behavior: 'smooth' }); }, [on1, cats.length]);
  return <>{cats.map((c) => { const n = fresh(c.id); const on = on1 === c.id; return <button key={c.id} ref={on ? mine : undefined} type="button" className={cls} data-cat={c.id} aria-pressed={on} aria-label={n ? `${c.name}, ${n} with something new` : undefined} onClick={() => { openCat(c.id); onPick?.(); }}>{c.name}{n > 0 && <span className="unread" aria-hidden="true">{n}</span>}</button>; })}</>;
}
export const AddCat = ({ bare }: { bare?: boolean }) => { const { cats } = useCats(); return <button type="button" className={bare ? 'addcat' : 'chip'} data-words={!cats.length || undefined} aria-label="New category" title="New category" onClick={() => ask({ newCat: true })}><Plus size={bare && cats.length ? 20 : 17} />{!cats.length && 'Category'}</button>; };
/** All, then every category, then a new one. */
export const Cats = () => { const { now } = useCats(); return <div className="chips cats" role="group" aria-label="Categories"><button type="button" className="chip" aria-pressed={!now} onClick={() => openCat('')}>All</button><CatKeys cls="chip" /><AddCat /></div>; };
/** Under a category's chats, or in place of them while it is empty. */
export function CatFoot({ n }: { n: number }) {
  const { now } = useCats(); const [pick, setPick] = useState(false); if (!now) return null;
  return <>{n ? <button className="btn catfoot" data-v="quiet" onClick={() => setPick(true)}><ListChecks size={18} />Choose chats for {now.name}</button> : <Empty title={`Nothing in ${now.name} yet`} action={<button className="btn" data-v="primary" onClick={() => setPick(true)}>Choose chats</button>}>Any chat or bot can go here.</Empty>}{pick && <Choose cat={now} onClose={() => setPick(false)} />}</>;
}
