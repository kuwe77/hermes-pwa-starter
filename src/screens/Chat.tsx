import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Archive, ArrowDown, ArrowUp, BellOff, BookText, Bookmark, CalendarClock, Camera, Check, ChevronDown, ChevronRight, CircleStop, Clock, Copy, CornerUpLeft, Download, FileText, Images, Folder, FolderOpen, Info, Languages, Mic, MoreHorizontal, NotebookPen, PanelRight, Phone, Pin, Play, Plus, RotateCcw, Shapes, SquarePen, Trash2, X, Zap } from 'lucide-react';
import type { FileItem, Bot, MediaItem, Message, TimelineItem, TimelinePage, ToolStep, Topic } from '../../shared/types.ts';
import type { Re } from '../../shared/reply.ts';
import { ask, cap, change, doing, stays, whoIn } from '../lib/chats.ts';
import { archive, parting } from '../ui/ChatMenu.tsx';
import { api, type ApiFail } from '../lib/api.ts';
import { addWords, draft, edit, fit, MAX_FILES, putBack, useDraft, type Att } from '../lib/draft.ts';
import { useDesignId, usePart } from '../lib/design.ts';
import { returned, useStay } from '../lib/place.ts';
import { go, link, useCardParam, useEntry, useParam, useRoomy } from '../lib/router.ts';
import { percent } from '../lib/far.ts';
import { copyImage, copyVideo, download, pastedVideo, useInHand, type Piece } from '../lib/save.ts';
import { attempt, dropHeld, dropUnsent, key, loadFeed, loadTurn, onLive, openFeed, send, toast, useApp } from '../lib/store.ts';
import { clock, day, dayKey, full, hourOf, took } from '../lib/time.ts';
import { micAsk, micError, record, silentFrom, transcribe, type Recorder } from '../lib/voice.ts';
import { CardView } from '../ui/CardView.tsx';
import { picksItself } from '../lib/mic.ts';
import { MicSheet } from '../ui/MicPick.tsx';
import { Ring, useFar } from '../ui/Far.tsx';
import { Bar, Confirm, copy, Empty, offer, press, Sheet, Skeleton, Switch, Trouble, Under, useGrow, useLoad, useNow } from '../ui/kit.tsx';
import { Wave } from '../ui/Wave.tsx';
import { Markdown } from '../ui/Markdown.tsx';
import { Media, shown } from '../ui/Media.tsx';
import { ModelKey } from '../ui/Models.tsx';
import { Ahead, By, Members, Onward, useCalls } from '../ui/Group.tsx';
import { Quoted, Replying, reOf, seek, useSwipe } from '../ui/Reply.tsx';
import { Album, Gallery } from '../ui/Album.tsx';
import { EventRow } from './Events.tsx';

const E = encodeURIComponent;
/** Stays at the newest line, and stays put when older pages arrive above. */
function useEnd(items: unknown, loaded: unknown) {
  const box = useRef<HTMLDivElement>(null); const stick = useRef(!returned(true)); const older = useRef(false); const prevH = useRef(0);
  const toEnd = useCallback((smooth = false) => { const b = box.current; if (b) b.scrollTo({ top: b.scrollHeight, behavior: smooth ? 'smooth' : 'instant' }); }, []);
  /* It may come in after the place they left was given up on; then it opens at the end. */ const late = useRef(!stick.current);
  useLayoutEffect(() => { const b = box.current; if (!b) return; if (items && late.current) { late.current = false; if (!returned(true)) stick.current = true; } if (older.current) { b.scrollTop += b.scrollHeight - prevH.current; older.current = false; } else if (stick.current) toEnd(); }, [items, toEnd]);
  useEffect(() => { const b = box.current; if (!b) return; const ro = new ResizeObserver(() => { if (stick.current) toEnd(); }); ro.observe(b); if (b.firstElementChild) ro.observe(b.firstElementChild); return () => ro.disconnect(); }, [toEnd, loaded]);
  /** Call on scroll. Returns how far the end is. */
  const moved = (more: (() => Promise<unknown>) | null) => { const b = box.current; if (!b) return 0; /* put to sleep under another page */ const gap = b.scrollHeight - b.scrollTop - b.clientHeight; stick.current = gap < 90; if (b.scrollTop < 500 && more && !older.current) { older.current = true; prevH.current = b.scrollHeight; void more().then(() => setTimeout(() => { older.current = false; }, 400)); } return gap; };
  return { box, stick, toEnd, moved };
}
export function Chat({ id }: { id: string }) { const sid = useParam('session'); const at = useParam('at'); return sid || at ? <Past key={`${sid}|${at}`} topicId={id} sid={sid} /> : <Room id={id} />; }

/** Looking back: an older session, one moment in a topic, or an old chat with no topic. Read only, never live, and never marks anything as read. */
export function Past({ topicId, sid }: { topicId?: string; sid?: string | null }) {
  const topic = useApp((s) => s.topics?.find((t) => t.id === topicId)); const at = Number(useParam('at')) || null; const [page, setPage] = useStay<TimelinePage | null>('past', null); const [err, setErr] = useState(''); const [menu, setMenu] = useState<Message | null>(null); const { box, moved } = useEnd(page?.items, !!page);
  const load = async (before: number | null) => {
    const q = new URLSearchParams(); if (before) q.set('before', String(before)); if (topicId && sid) q.set('session', sid);
    try { const p = await api<TimelinePage>(`${topicId ? `/api/topics/${E(topicId)}` : `/api/sessions/${E(sid!)}`}/timeline?${q}`); setErr(''); setPage((o) => (o && before !== first ? { items: [...p.items.filter((i) => !o.items.some((x) => key(x) === key(i))), ...o.items], before: p.before } : o && p.items[0] && o.items.some((x) => key(x) === key(p.items[0])) ? { items: [...o.items.slice(0, o.items.findIndex((x) => key(x) === key(p.items[0]))), ...p.items], before: key(o.items[0]) === key(p.items[0]) ? p.before : o.before } : p)); } catch (e) { setErr((e as Error).message); }
  };
  const first = at ? at + 1 : null; useEffect(() => { void load(first); }, []);
  useEffect(() => onLive((e) => { if (e.type === 'card') setPage((o) => o && { ...o, items: o.items.map((i) => (i.type === 'card' && i.card.id === e.card.id ? { ...i, card: e.card } : i)) }); }), []);
  const hit = at ? page?.items.findLast((i) => i.at === at) : undefined; const from = page?.items[0]?.at; const live = topicId && `/t/${E(topicId)}`;
  return <section className="chat"><Bar parent={live ?? '/search'} title={topic?.name ?? (topicId ? ' ' : 'Old chat')} sub={sid ? 'Older session, read only' : 'Looking back, read only'} />
    <div ref={box} className="scroll feed" onScroll={() => moved(page?.before ? () => load(page.before) : null)}><div className="inner">{!page ? (err ? <Trouble error={err} retry={() => void load(first)} /> : <Skeleton rows={5} h={72} />) : !page.items.length ? <Empty title="Nothing here">No messages are left from this one.</Empty> : <>{page.before && <p className="day">Loading earlier</p>}<Feed items={page.items} onMenu={setMenu} topicId={topicId ?? ''} onSeek={(re) => seek(page.items, re)} hit={hit && key(hit)} /></>}</div></div>
    <div className="pastbar"><span className="mid sm">{at ? `Up to ${full(at)}` : from ? `From ${full(from)}` : ''}</span>{live ? <button className="btn" data-v="primary" onClick={() => go(live, true)}>{sid ? 'Back to now' : 'Go to latest'}</button> : <button className="btn" data-v="primary" onClick={() => go('/', true)}>Go to chats</button>}</div>
    {menu && <MsgMenu m={menu} topicId={topicId} onClose={() => setMenu(null)} />}
  </section>;
}
const sideWas = () => { try { return localStorage.getItem('chat-side') !== 'shut'; } catch { return true; } };
function Room({ id }: { id: string }) {
  // With room to spare, what is known about a chat stays open beside it. They can shut it, and it stays shut.
  const roomy = useRoomy(useDesignId() === 'crew'); const [side, setSide] = useState(sideWas); const flip = (on: boolean) => { setSide(on); try { localStorage.setItem('chat-side', on ? 'open' : 'shut'); } catch {} };
  const Lead = usePart('Lead');
  const topic = useApp((s) => s.topics?.find((t) => t.id === id)); const feed = useApp((s) => s.feeds[id]); const ready = useApp((s) => !!s.topics && s.synced > 0); /* The list kept on the phone may not have a new topic yet. */
  const { box, stick, toEnd, moved } = useEnd(feed?.items, feed?.loaded); const [away, setAway] = useState(false); const [menu, setMenu] = useState<Message | null>(null); const [info, setInfo] = useState(false);
  useLayoutEffect(() => { openFeed(id); }, [id]);
  // Back to this same chat from this same chat: nothing is drawn anew, so say here whether they had left it at the end.
  const entry = useEntry(); useLayoutEffect(() => { if (!returned()) return; stick.current = !returned(true); if (stick.current) toEnd(); }, [entry, toEnd]); useEffect(() => { void loadFeed(id); void loadTurn(id); }, [id]);
  /* Lying under another page it has not been read. */ const under = useContext(Under); const count = feed?.items.length ?? 0; const lastKey = count && !feed!.stale ? key(feed!.items[count - 1]) : '';
  useEffect(() => { if (!lastKey || under) return; const mark = () => { if (document.visibilityState === 'visible') void api(`/api/topics/${E(id)}/read`, { method: 'POST' }).catch(() => {}); }; mark(); document.addEventListener('visibilitychange', mark); return () => document.removeEventListener('visibilitychange', mark); }, [id, lastKey, under]);
  // From an alert: bring that card into view once, then leave the scroll alone.
  const want = useCardParam(); const shown = useRef('');
  useEffect(() => { if (!want || shown.current === want || !feed?.loaded || returned()) return; const el = box.current?.querySelector<HTMLElement>(`#${CSS.escape(`card-${want}`)}`); if (!el) return; shown.current = want; stick.current = false; el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); }, [want, feed]);
  const items = useRef(feed?.items); items.current = feed?.items; const find = useCallback((re: Re) => { stick.current = false; seek(items.current ?? [], re); }, [stick]);
  /** Straight to typing, and in the same breath as the touch: iOS only brings the keyboard up then. A question Hermes is waiting on has its own box, and only that one reaches Hermes now. */
  const reply = useCallback((k: string) => {
    const i = items.current?.find((x) => key(x) === k); if (!i) return;
    const own = i.type === 'card' && i.card.source === 'question' && i.card.state === 'open' && i.card.reply ? box.current?.querySelector<HTMLTextAreaElement>(`#${CSS.escape(`card-${k}`)} .replybox textarea`) : null;
    if (!own) flushSync(() => edit(id, { re: reOf(i, whoIn(useApp.getState().topics?.find((t) => t.id === id))) })); (own ?? box.current?.closest('.chat')?.querySelector<HTMLTextAreaElement>('.compose form textarea'))?.focus();
  }, [id, box]);
  const mark = useSwipe(box, reply, !ready || !!topic);
  const onScroll = () => setAway(moved(feed?.before ? () => loadFeed(id, true) : null) > 500);
  if (ready && !topic) return <section className="screen"><Bar title="Not found" parent="/" /><Empty title="That topic is not here">It may have been removed from Hermes.</Empty></section>;
  const beside = roomy && side && !!topic;
  return <section className="chat" data-side={beside || undefined}>
    <Bar parent="/" lead={Lead && <Lead id={id} />} title={<button style={{ fontWeight: 'inherit', font: 'inherit', maxWidth: '100%' }} className="clip" onClick={() => (roomy ? flip(!side) : setInfo(true))}>{topic?.name ?? ' '}</button>} sub={topic ? <Sub topic={topic} /> : ' '}>{topic?.kind !== 'group' && <button className="ib" aria-label="Call about this" onClick={() => go(`/call/${E(id)}`)}><Phone size={22} /></button>}{roomy ? <button className="ib" aria-label={side ? 'Hide details' : 'Show details'} aria-expanded={side} onClick={() => flip(!side)}><PanelRight size={22} /></button> : <button className="ib" aria-label="Topic options" onClick={() => setInfo(true)}><MoreHorizontal size={24} /></button>}</Bar>
    <div ref={box} className="scroll feed" onScroll={onScroll}><div className="inner">{mark}
      {!feed?.loaded ? (feed?.error ? <Trouble error={feed.error} retry={() => void loadFeed(id)} /> : <Skeleton rows={5} h={72} />) : <>{feed.before && <p className="day">Loading earlier</p>}{!feed.items.length && <Empty mark title={topic?.bot?.paused ? topic.name : `Say something to ${whoIn(topic)}`}>{topic?.group ? 'Everyone answers, one after another. Write @ and a name to ask only one of them.' : <>{topic?.bot?.role ? `${topic.bot.role}. ` : ''}{!topic?.bot?.paused && 'Type below, hold a voice note or call.'}</>}</Empty>}<Feed items={feed.items} onMenu={setMenu} topicId={id} onReply={reply} onSeek={find} /><Live id={id} /></>}
    </div></div>
    {topic?.bot?.paused ? <Paused topic={topic} /> : <Composer id={id} away={away} toEnd={() => { stick.current = true; toEnd(true); }} notes={!!topic?.notesOnly} onSeek={find} onSent={() => { stick.current = true; }} />}
    {menu && <MsgMenu m={menu} topicId={id} onReply={reply} onClose={() => setMenu(null)} />}{info && topic && !roomy && <TopicInfo id={id} onClose={() => setInfo(false)} />}{beside && <aside className="tinfo scroll" aria-label={`About ${topic.name}`}><TopicInfo key={id} id={id} side onClose={() => {}} /></aside>}
  </section>;
}
/** A bot that was paused answers nobody, so there is nothing to type into. */
function Paused({ topic }: { topic: Topic }) {
  const [busy, setBusy] = useState(false); const on = async () => { setBusy(true); await attempt(api<Bot>(`/api/bots/${E(topic.bot!.id)}/resume`, { method: 'POST' }), `${topic.name} is back on`); setBusy(false); };
  return <div className="pastbar"><span className="mid sm">{topic.name} is paused and will not answer.</span><button className="btn" data-v="primary" disabled={busy} onClick={() => void on()}>{busy ? 'Turning on' : 'Turn on'}</button></div>;
}
function Sub({ topic }: { topic: Topic }) { return <>{topic.notesOnly ? `Notes only, ${whoIn(topic)} will not reply` : topic.group ? topic.group.members.map((m) => m.name).join(', ') : topic.kind === 'bot' ? topic.bot?.role || 'Direct chat' : [topic.lockedTo && `Works on ${topic.lockedTo}`, (topic.kind === 'app' || topic.kind === 'pa') && 'App only'].filter(Boolean).join(', ') || (topic.kind === 'dm' ? 'Direct chat' : 'Shared with Telegram')}</>; }

interface Acts { onMenu: (m: Message) => void; onSeek: (re: Re) => void; /** Missing where they can only read. */ onReply?: (id: string) => void }
function Feed({ items, topicId, hit, ...acts }: { items: TimelineItem[]; topicId: string; hit?: string } & Acts) {
  let last = ''; let who = ''; const now = useRef(items); now.current = items;
  const album = useMemo(() => ({ topicId, list: () => now.current.flatMap((i) => (i.type === 'message' ? i.message.media : i.type === 'card' ? i.card.media : []).filter((m) => !m.missing).map((m) => shown(m, i.at))) }), [topicId]);
  return <Album.Provider value={album}>{items.map((i) => { const d = dayKey(i.at); const sep = d !== last; last = d; const w = i.type === 'message' ? `${i.message.role}${i.message.by ? `:${i.message.by.id}:${i.message.by.name}` : ''}` : i.type; const change = w !== who || sep; who = w; return <div key={key(i)} className={hit === key(i) ? 'hit' : undefined} style={hit === key(i) ? undefined : { display: 'contents' }}>{sep && <div className="day">{day(i.at)}</div>}{i.type === 'card' ? <div data-re={key(i)} style={{ margin: '14px 0 6px', maxWidth: 560, width: '100%' }}><CardView card={i.card} onReply={acts.onReply} /></div> : i.type === 'event' ? <div className="list" data-re={key(i)} style={{ margin: '10px 0 4px', maxWidth: 560, width: '100%' }}><EventRow e={i.event} here onReply={acts.onReply} /></div> : <Bubble m={i.message} change={change} topicId={topicId} {...acts} />}</div>; })}</Album.Provider>;
}
function Bubble({ m, change, onMenu, onSeek, onReply, topicId }: { m: Message; change: boolean; topicId: string } & Acts) {
  const Face = usePart('Face');
  if (m.role === 'system' && m.id.startsWith('g:')) return <p className="gline" data-bad={m.failed || undefined}>{m.text}</p>;
  const cls = `msg ${m.role === 'you' ? 'you' : 'assistant'}${change ? ' turnchange' : ''}`;
  if (m.role === 'you') return <div className={cls} data-re={m.id} data-d={m.delivery} data-long={m.text.length > 120 || m.text.includes('\n') || undefined}><Media items={m.media} />{(m.text || m.re) && <div className="bub" onContextMenu={(e) => { e.preventDefault(); onMenu(m); }}>{m.re && <Quoted re={m.re} onSeek={onSeek} />}{m.text && <Markdown text={m.text} />}</div>}<span className="meta">{m.via === 'voice' && <Mic size={12} aria-label="By voice" />}{m.delivery === 'failed' ? <><button style={{ color: 'var(--bad-ink)', fontWeight: 650, display: 'flex', gap: 4, alignItems: 'center', minHeight: 44 }} onClick={() => void send(topicId, m.text, { clientId: m.clientId, media: m.media, fileIds: m.media.map((x) => x.fileId), re: m.re })}><RotateCcw size={14} />Not sent. Try again</button><button style={{ fontWeight: 650, minHeight: 44, padding: '0 8px' }} onClick={() => (topicId.startsWith('group:') ? void dropHeld(topicId, m.clientId!) : dropUnsent(topicId, m.clientId!))}>Remove</button></> : m.delivery === 'held' ? <>Goes out when they finish<button style={{ fontWeight: 650, minHeight: 44, padding: '0 0 0 8px' }} onClick={() => void dropHeld(topicId, m.clientId!)}>Remove</button></> : m.delivery === 'sending' ? 'Sending' : clock(m.at)}{/^[mg]:/.test(m.id) && (m.text || m.media.some((x) => !x.missing)) && <button className="ib small" aria-label="Message options" onClick={() => onMenu(m)}><MoreHorizontal size={16} /></button>}</span></div>;
  return <div className={cls} data-re={m.id}>{change && (m.by ? (Face && m.by.id ? <Face id={m.by.id} name={m.by.name} /> : <By {...m.by} />) : Face && <Face id={topicId} />)}{m.text && <Markdown text={m.text} />}<Media items={m.media} />{m.failed && <p className="sm" style={{ color: 'var(--bad-ink)' }}>This turn did not finish.</p>}<div className="msgacts">{onReply && <button className="ib" aria-label="Reply to this" onClick={() => onReply(m.id)}><CornerUpLeft size={18} /></button>}{m.text && <button className="ib" aria-label="Copy" onClick={async () => { if (await copy(m.text)) toast('Copied'); }}><Copy size={17} /></button>}<button className="ib" aria-label="Message options" onClick={() => onMenu(m)}><MoreHorizontal size={18} /></button><span className="meta" style={{ marginLeft: 4 }}>{clock(m.at)}</span></div></div>;
}

function Live({ id }: { id: string }) {
  const Working = usePart('Working');
  const t = useApp((s) => s.turns[id]); const [all, setAll] = useState(false); const now = useNow(1000, !!t && t.state !== 'idle');
  if (!t || t.state === 'idle') return null; if (t.group) return <Ahead id={id} />;
  const steps = all ? t.steps : t.steps.slice(-4); const span = Math.max(4000, ...t.steps.map((s) => s.ms ?? now - s.startedAt));
  return <div className="live" aria-live="off">{Working && <Working id={id} state={t.state} />}{t.note && <Markdown text={t.note} live />}{t.steps.length > 0 && <div>{t.steps.length > 4 && <button className="btn" data-v="quiet" data-s="sm" style={{ marginLeft: -10 }} onClick={() => setAll(!all)}><ChevronDown size={16} style={{ transform: all ? 'rotate(180deg)' : undefined }} />{all ? 'Show fewer steps' : `${t.steps.length - 4} earlier steps`}</button>}<ol className="steps">{steps.map((s) => <StepRow key={s.id} s={s} now={now} span={span} />)}</ol></div>}{t.draft && <Markdown text={t.draft} live />}</div>;
}
/** Bar length is how long the step really took, on one shared scale. */
function StepRow({ s, now, span }: { s: ToolStep; now: number; span: number }) { const ms = s.ms ?? now - s.startedAt; return <li data-on={s.ms === null || undefined} data-err={s.error || undefined}><span className="clip">{s.label}</span><span data-num className="xs">{took(ms)}</span><i className="runbar" style={{ width: `${Math.max(1, (ms / span) * 100)}%` }} /></li>; }

/** Whether spoken words are sent at once. Never when something is in the box already: then they are an addition to it, and they send the whole. */
const goesOut = (id: string) => { const d = draft(id); return useApp.getState().me?.settings.confirmVoiceNotes === false && !d.text.trim() && !d.atts.length; };
/** Stopping one keeps the recording, so a slow line never stands between what is typed and Send. */
const writing = new Map<string, AbortController>();
const noSound = (b: Blob) => { const from = silentFrom(b); if (from) toast(`No sound came from ${from}.`, true); };
/** Not tied to the screen: they can leave the topic while it is written down, and the words are in the box when they are back. */
/** `alone`: the box was empty when they began to speak. A photo that failed to go up since then must not turn an addition into a message of its own. */
/** More than one is a single note, spoken into one microphone after another. Its words belong together. */
async function writeDown(id: string, all: Blob[], alone: boolean): Promise<'done' | 'empty' | 'silent' | 'kept'> {
  const cut = new AbortController(); writing.set(id, cut); edit(id, (x) => ({ notes: [...x.notes, ...all.filter((b) => !x.notes.includes(b))], busy: 'Writing it down' }));
  let why: 'empty' | 'silent' | 'kept' = 'kept'; const words: string[] = []; const through: Blob[] = [];
  for (const b of all) {
    const from = silentFrom(b); why = 'kept'; const t = await transcribe(b, cut.signal).catch((e: ApiFail) => { if (cut.signal.aborted) return null; if (e.code === 'no_speech') why = from ? 'silent' : 'empty'; else if (e.code === 'too_short') why = 'silent'; if (!(from && why === 'silent') && !(all.length > 1 && why !== 'kept')) toast(e.message, true); return null; });
    if (t) words.push(t); if (t !== null || (why as string) === 'silent' || ((why as string) === 'empty' && all.length > 1)) through.push(b); else break;
  }
  // A recording with no sound in it has nothing to come back for.
  writing.delete(id); edit(id, (x) => ({ busy: '', notes: x.notes.filter((n) => !through.includes(n)) })); const whole = through.length === all.length; const t = words.join(' ');
  if (!t && !whole) return why; if (!t && (why as string) === 'silent') return why;
  if (!t) toast('Nothing heard. Try again.', true); else if (!alone || !whole || !goesOut(id)) addWords(id, t, true); else { const { re } = draft(id); edit(id, { re: null }); void send(id, t, { via: 'voice', re }); }
  return 'done';
}
function Composer({ id, away, toEnd, notes, onSent, onSeek }: { id: string; away: boolean; toEnd: () => void; notes: boolean; onSent: () => void; onSeek: (re: Re) => void }) {
  const d = useDraft(id); const { text, atts, busy, re } = d; const who = useApp((s) => whoIn(s.topics?.find((t) => t.id === id))); const group = useApp((s) => s.topics?.find((t) => t.id === id)?.group ?? undefined); const [sheet, setSheet] = useState<'add' | 'when' | 'say' | 'mic' | null>(null); const [dumb, setDumb] = useState('');
  const state = useApp((s) => s.turns[id]?.state ?? 'idle'); const started = useApp((s) => s.turns[id]?.startedAt); const step = useApp((s) => { const w = s.turns[id]?.group?.who; return w?.length === 1 ? w[0].doing ?? undefined : doing(s.turns[id]?.group) ?? s.turns[id]?.steps.at(-1)?.label; }); /* Whose it is stands right above, where the answer will be. */ const pulse = useApp((s) => s.pulses[id] ?? 0);
  const [rec, setRec] = useState<Recorder | null>(null); const held = useRef<Recorder | null>(null); /* What was said into another microphone, before it was changed. */ const before = useRef<Promise<Blob>[]>([]); const alone = useRef(false); const opening = useRef(0); const pending = useRef(false); const [asking, setAsking] = useState(false); const here = useRef(true); const [recAt, setRecAt] = useState(0); const now = useNow(1000, state !== 'idle' || !!rec); const area = useRef<HTMLTextAreaElement>(null); const pick = useRef<HTMLInputElement>(null); const cam = useRef<HTMLInputElement>(null); const [stopping, setStopping] = useState(false);
  useEffect(() => { if (state === 'idle') setStopping(false); }, [state]);
  const was = useRef(state); const [heard, setHeard] = useState(''); useEffect(() => { if (was.current !== 'idle' && state === 'idle') setHeard(stopping ? 'Stopped' : `${cap(who)} replied`); else if (state !== 'idle') setHeard(''); was.current = state; }, [state]);
  // Leaving mid-recording closes the microphone but keeps what was said.
  useEffect(() => { here.current = true; return () => { here.current = false; opening.current++; pending.current = false; setAsking(false); const r = held.current; held.current = null; if (r) void Promise.all([...before.current.splice(0), r.stop()]).then((b) => { edit(id, (x) => ({ notes: [...x.notes, ...b] })); toast('Your voice note is kept in that chat'); }); }; }, [id]);
  const use = (r: Recorder | null) => { held.current = r; setRec(r); };
  const add = async (files: Iterable<File>) => {
    setSheet(null); if (group) return toast('Files cannot go to a group yet. Send it to one of the bots.', true); const { take, left } = fit(draft(id).atts.length, [...files]); if (left) toast(`Only ${MAX_FILES} files at a time. ${left} ${left === 1 ? 'was' : 'were'} left out.`, true);
    const fresh = take.map((f) => ({ f, a: { id: crypto.randomUUID(), name: f.name || 'Photo', url: f.type.startsWith('image/') ? URL.createObjectURL(f) : undefined } as Att })); edit(id, (x) => ({ atts: [...x.atts, ...fresh.map((x) => x.a)] }));
    for (const { f, a } of fresh) { if (!draft(id).atts.some((x) => x.id === a.id)) continue; const fd = new FormData(); fd.append('file', f); fd.append('topicId', id); const item = await attempt(api<MediaItem>('/api/files', { form: fd })); edit(id, (x) => ({ atts: item ? x.atts.map((y) => (y.id === a.id ? { ...y, item } : y)) : x.atts.filter((y) => y.id !== a.id) })); }
  };
  // On a phone the words get a line of their own above the buttons once they no longer fit beside them, and keep it until the box is empty.
  const [tall, setTall] = useState(false); useGrow(area, text, `${tall}${!!rec}`); useLayoutEffect(() => { const a = area.current!; if (!text) return setTall(false); const s = getComputedStyle(a); if (a.scrollHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom) > parseFloat(s.lineHeight) * 1.6) setTall(true); }, [text, rec]);
  const calls = useCalls(group?.members, text, area, (t) => edit(id, { text: t }));
  // The words scroll on beneath this box, so the feed needs to know how tall it is.
  const box = useRef<HTMLDivElement>(null); useLayoutEffect(() => { const el = box.current!; const chat = el.parentElement!; const f = () => chat.style.setProperty('--comp', `${el.offsetHeight}px`); f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect(); }, []);
  // On a big screen: files can be dropped anywhere on the chat, and typing starts here without a click first.
  const [over, setOver] = useState(false); const take = useRef(add); take.current = add;
  useEffect(() => {
    const chat = box.current!.parentElement!; let deep = 0; const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); deep++; setOver(true); }; const stay = (e: DragEvent) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'copy'; } };
    const leave = (e: DragEvent) => { if (files(e) && --deep <= 0) { deep = 0; setOver(false); } }; const drop = (e: DragEvent) => { if (!files(e)) return; e.preventDefault(); deep = 0; setOver(false); void take.current(e.dataTransfer!.files); };
    const type = (e: globalThis.KeyboardEvent) => {
      const paste = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v'; if (e.defaultPrevented || e.altKey || (!paste && (e.metaKey || e.ctrlKey || e.key.length !== 1 || e.key === ' ')) || document.querySelector('dialog[open]')) return;
      if (!document.activeElement?.matches('input, textarea, select, [contenteditable]')) area.current?.focus();
    };
    chat.addEventListener('dragenter', enter); chat.addEventListener('dragover', stay); chat.addEventListener('dragleave', leave); chat.addEventListener('drop', drop); document.addEventListener('keydown', type);
    return () => { chat.removeEventListener('dragenter', enter); chat.removeEventListener('dragover', stay); chat.removeEventListener('dragleave', leave); chat.removeEventListener('drop', drop); document.removeEventListener('keydown', type); };
  }, []);
  // While they speak, and until the words are in, nothing goes out: it would leave without them.
  const uploading = atts.some((a) => !a.item); const has = !!text.trim() || atts.length > 0; const can = has && !uploading && !rec && !busy;
  const submit = (sendAt?: number) => { if (!can) return; const media = atts.map((a) => a.item!); edit(id, { text: '', atts: [], voiced: false, re: null }); setSheet(null); onSent(); void send(id, text.trim(), { fileIds: media.map((m) => m.fileId), media, via: d.voiced ? 'voice' : 'app', sendAt, re }).then((ok) => { if (!ok && sendAt) putBack(id, { text, atts, voiced: d.voiced, re }); }); };
  async function mic(again = false) {
    if (rec && !again) { opening.current++; pending.current = false; setAsking(false); use(null); edit(id, { busy: 'Writing it down' }); if (alone.current && goesOut(id)) onSent(); const all = await Promise.all([...before.current.splice(0), rec.stop()]); const b = all.at(-1)!; if ((await writeDown(id, all, alone.current)) === 'silent' && silentFrom(b)) { if (!here.current || picksItself() || !matchMedia('(min-width: 900px)').matches || document.querySelector('dialog[open]')) return noSound(b); setDumb(silentFrom(b)!); setSheet('mic'); return; } const a = area.current; if (a) { a.focus(); requestAnimationFrame(() => { a.scrollTop = a.scrollHeight; }); } return; }
    // The browser may be waiting for an answer they never saw, so pressing again asks again and only the last press counts.
    if (pending.current && !asking) return; pending.current = true; const mine = ++opening.current; const still = () => here.current && mine === opening.current; const slow = setTimeout(() => { if (still()) setAsking(true); }, 600);
    try {
      const r = await record(still); if (r) {
        // The other one listens until this one does, so nothing said in between is lost.
        const old = held.current; if (!old) { setRecAt(Date.now()); alone.current = goesOut(id); } else if (old.silent(1)) old.cancel(); else before.current.push(old.stop());
        use(r); if (r.missed) toast(`${r.missed} did not open. This is ${r.mic}.`, true);
      }
    } catch (e) { if (still()) toast(micError(e), true); } clearTimeout(slow); if (still()) { pending.current = false; setAsking(false); }
  }
  const stop = async () => { setStopping(true); if (!(await attempt(api(`/api/topics/${E(id)}/stop`, { method: 'POST' })))) setStopping(false); };
  const steer = async () => { const t = text.trim(); if (!t) return; edit(id, { text: '', re: null }); if (!(await attempt(api(`/api/topics/${E(id)}/steer`, { json: { text: t, re } }), `${who} will take it into account now`))) putBack(id, { text: t, voiced: d.voiced, re }); };
  // Someone may think before they speak, so it waits a while. On a phone there is nothing to change.
  const dead = !!rec && !picksItself() && rec.silent(50); const label = rec ? (dead ? `No sound from ${rec.mic}` : 'Listening') : asking ? micAsk() : busy || (state === 'waiting' ? 'Waiting for you' : state === 'queued' ? 'Next in line' : stopping ? 'Stopping' : step ?? 'Thinking');
  return <>{over && <div className="dropit" aria-hidden="true"><b>Drop to add to your message</b></div>}<div className="compose" ref={box}><p className="vh" role="status">{heard}</p>{away && <button className="tobottom" aria-label="Go to latest" onClick={toEnd}><ArrowDown size={22} /></button>}
    {(state !== 'idle' || rec || asking || busy) && <div className="status" data-s={state} role="status"><Wave state={rec || state === 'queued' || busy ? 'working' : state} pulse={pulse} level={rec?.level} /><span className="clip">{label}</span>{(rec || (state !== 'idle' && started)) && <span className="muted" data-num aria-hidden="true">{took(now - (rec ? recAt : started!))}</span>}{rec ? <>{!picksItself() && <button className="btn micname" data-v="quiet" data-s="sm" aria-label={`Microphone: ${rec.mic}. Change`} onClick={() => { setDumb(dead ? rec.mic : ''); setSheet('mic'); }}><span className="clip">{dead ? 'Change' : rec.mic}</span><ChevronDown size={15} /></button>}<button className="btn" data-v="quiet" data-s="sm" onClick={() => { opening.current++; pending.current = false; before.current = []; rec.cancel(); use(null); }}>Cancel</button></> : asking ? <button className="btn" data-v="quiet" data-s="sm" onClick={() => { opening.current++; pending.current = false; setAsking(false); }}>Cancel</button> : busy || state === 'working' || state === 'waiting' ? <>{busy ? <button className="btn" data-v="quiet" data-s="sm" onClick={() => writing.get(id)?.abort()}>Cancel</button> : text.trim() && state === 'working' && !group && <button className="btn" data-s="sm" onClick={steer}><Zap size={16} />Tell now</button>}{(state === 'working' || state === 'waiting') && <button className="btn" data-v="danger" data-s="sm" disabled={stopping} onClick={stop}><CircleStop size={17} />Stop</button>}</> : null}</div>}
    {d.notes.length > 0 && !rec && !asking && !busy && <div className="status" role="status"><span className="clip">{d.notes.length > 1 ? `${d.notes.length} voice notes` : 'Voice note'} not sent yet</span><button className="btn" data-v="quiet" data-s="sm" onClick={() => edit(id, { notes: [] })}>Discard</button><button className="btn" data-s="sm" onClick={async () => { const lone = goesOut(id); if (lone) onSent(); for (const b of d.notes) { const r = await writeDown(id, [b], lone); if (r === 'kept') break; if (r === 'silent') noSound(b); } }}>Write it down</button></div>}
    {group && !rec && !asking && !busy && <Onward id={id} />}{calls.list}
    {re && <Replying re={re} onSeek={onSeek} onClose={() => edit(id, { re: null })} />}
    {atts.length > 0 && <div className="atts" style={{ paddingTop: state === 'idle' ? 0 : undefined }}>{atts.map((a) => <div key={a.id} className="att" style={{ opacity: a.item ? 1 : 0.55 }}>{a.url ? <img src={a.url} alt="" /> : <span>{a.name}</span>}<button aria-label={`Remove ${a.name}`} onClick={() => edit(id, (x) => ({ atts: x.atts.filter((y) => y.id !== a.id) }))}><X size={15} /></button></div>)}</div>}
    <form data-tall={tall || undefined} data-has={has || undefined} onSubmit={(e) => { e.preventDefault(); submit(); }}><button type="button" className="ib plus" aria-label="Add" {...press(() => setSheet('add'))}><Plus size={25} /></button><textarea ref={area} rows={1} aria-label="Message" placeholder={notes ? 'Save a note' : `Message ${who}`} value={text} {...calls.aria} onSelect={calls.see} onChange={(e) => { edit(id, { text: e.target.value }); calls.see(); }} onKeyDown={(e) => { if (calls.key(e)) return; if (e.key === 'Escape' && re && !e.nativeEvent.isComposing) { e.preventDefault(); edit(id, { re: null }); } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(hover: hover) and (min-width: 900px)').matches) { e.preventDefault(); submit(); } }} onPaste={(e) => { const { files } = e.clipboardData; const v = pastedVideo(e.clipboardData.getData('text/plain'), files); if (!v) { if (files.length) { e.preventDefault(); void add(files); } return; } e.preventDefault(); if (group) return void add([]); if (fit(draft(id).atts.length, [v]).left) toast(`Only ${MAX_FILES} files at a time.`, true); else edit(id, (x) => ({ atts: [...x.atts, { id: crypto.randomUUID(), name: v.name, item: v }] })); }} />{!notes && !rec && !group && <ModelKey key={id} topicId={id} tight={!!text && !tall} />}<button key="mic" type="button" className={has && !rec ? 'ib mic' : 'send'} data-idle={rec || has ? undefined : ''} data-rec={rec ? '' : undefined} aria-label={rec ? 'Finish voice note' : has ? 'Add by voice' : 'Voice note'} disabled={!!busy} onClick={() => void mic()}>{rec ? <Check size={24} /> : <Mic size={22} />}</button>{has && !rec && <button className="send" aria-label="Send" disabled={!can} onContextMenu={(e) => { e.preventDefault(); if (!notes) setSheet('when'); }}><ArrowUp size={24} strokeWidth={2.4} /></button>}</form>
    <input ref={pick} type="file" multiple hidden onChange={(e) => { if (e.target.files) void add(e.target.files); e.target.value = ''; }} /><input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files) void add(e.target.files); e.target.value = ''; }} />
    {sheet === 'add' && <Sheet title="Add" onClose={() => setSheet(null)}><div className="list">{!group && <><button className="row" onClick={() => pick.current?.click()}><FolderOpen size={22} color="var(--accent-ink)" />Photo or file</button><button className="row camrow" onClick={() => cam.current?.click()}><Camera size={22} color="var(--accent-ink)" />Take a photo</button></>}<button className="row" onClick={() => setSheet('say')}><Bookmark size={22} color="var(--accent-ink)" />Quick phrases</button><button className="row" disabled={!can || notes} style={{ opacity: can && !notes ? 1 : 0.5 }} onClick={() => setSheet('when')}><CalendarClock size={22} color="var(--accent-ink)" /><span className="mid">Send later{notes && <span className="sm">Notes are saved straight away</span>}</span></button></div></Sheet>}
    {sheet === 'mic' && <MicSheet silent={dumb} onPick={() => { if (held.current) void mic(true); }} onClose={() => setSheet(null)} />}{sheet === 'when' && <When title="Send later" onPick={(t) => submit(t)} onClose={() => setSheet(null)} />}{sheet === 'say' && <Phrases id={id} current={text} onUse={(t) => { addWords(id, t); setSheet(null); }} onClose={() => setSheet(null)} />}
  </div></>;
}
export function When({ title, onPick, onClose }: { title: string; onPick: (t: number) => void; onClose: () => void }) {
  const [v, setV] = useState('');
  const opts = ([['In 1 hour', Date.now() + 36e5], ['Tonight, 9 pm', hourOf(21)], ['Tomorrow, 9 am', hourOf(9, 1)]] as [string, number][]).filter(([, t]) => t > Date.now() + 6e4);
  return <Sheet title={title} onClose={onClose}><div style={{ display: 'grid', gap: 8 }}>{opts.map(([l, t]) => <button key={l} className="btn" onClick={() => onPick(t)}>{l}</button>)}<label className="f" style={{ marginTop: 10 }}>Pick a time<input className="field" type="datetime-local" value={v} onChange={(e) => setV(e.target.value)} /></label><button className="btn" data-v="primary" disabled={!v} onClick={() => { const t = new Date(v).getTime(); t > Date.now() ? onPick(t) : toast('Pick a time that has not passed', true); }}>Set</button></div></Sheet>;
}
function Phrases({ id, current, onUse, onClose }: { id: string; current: string; onUse: (t: string) => void; onClose: () => void }) {
  const { data, error, reload } = useLoad(() => api<{ id: string; label: string; text: string; topicId: string | null }[]>('/api/shortcuts'), []); const list = data?.filter((x) => !x.topicId || x.topicId === id);
  return <Sheet title="Quick phrases" onClose={onClose}>{!list ? (error ? <Trouble error={error} retry={reload} /> : <Skeleton rows={4} h={48} />) : <div className="list">{list.map((p) => <div key={p.id} className="row" style={{ padding: '4px 4px 4px 14px' }}><button className="mid" style={{ minHeight: 48, alignContent: 'center' }} onClick={() => onUse(p.text)}><b className="clip">{p.label}</b>{p.text !== p.label && <span className="sm muted clip">{p.text}</span>}</button><button className="ib muted" aria-label={`Delete ${p.label}`} onClick={async () => { await attempt(api(`/api/shortcuts/${p.id}`, { method: 'DELETE' })); reload(); }}><Trash2 size={18} /></button></div>)}</div>}{current.trim() && <button className="btn" style={{ width: '100%', marginTop: 14 }} onClick={async () => { await attempt(api('/api/shortcuts', { json: { label: current.trim().slice(0, 40), text: current.trim(), topicId: null } }), 'Saved'); reload(); }}>Save what I typed as a phrase</button>}</Sheet>;
}

const Item = ({ icon: Icon, children, on }: { icon: typeof Copy; children: string; on: () => void }) => <button className="row" onClick={on}><Icon size={21} color="var(--accent-ink)" /><span className="mid wrap2">{children}</span></button>;
/** A download from the menu. The line itself says how far it is, and the menu stays until it is saved. */
function Get({ files, icon: Icon = Download, on, children }: { files: Piece[]; icon?: typeof Copy; on: (l: Piece[]) => Promise<void>; children: string }) {
  const far = useFar(files); return <button className="row" data-far={far ? (far.ready ? 'ready' : '') : undefined} onClick={() => void on(files)}>{far && !far.ready ? <Ring n={far.n} size={21} /> : <Icon size={21} color="var(--accent-ink)" />}<span className="mid wrap2">{far?.ready ? 'It is ready. Tap to save' : children}</span>{far && !far.ready && <span className="sm muted num">{percent(far.n)}</span>}</button>;
}
function MsgMenu({ m, topicId, onReply, onClose }: { m: Message; topicId?: string; onReply?: (id: string) => void; onClose: () => void }) {
  const [out, setOut] = useState<{ title: string; md: string | null } | null>(null); const [when, setWhen] = useState(false);
  const files = m.media.filter((x) => !x.missing).map((x) => ({ id: x.fileId, name: x.name, mime: x.mime, kind: x.kind })); const pics = files.filter((x) => x.kind === 'image'); const films = files.filter((x) => x.kind === 'video').length; const [at, setAt] = useState(0); const pic = pics[at]; useInHand(pic);
  const keep = async (l: Piece[]) => { if (await download(l)) onClose(); };
  const explain = async (as: string, title: string) => { setOut({ title, md: null }); const r = await attempt(api<{ markdown: string }>('/api/explain', { json: { text: m.text, as } })); r ? setOut({ title, md: r.markdown }) : setOut(null); };
  if (when) return <When title="Remind me about this" onClose={onClose} onPick={async (at) => { onClose(); await attempt(api('/api/remind', { json: { topicId, messageId: m.id, text: m.text.slice(0, 300), at } }), `Reminder set for ${full(at)}`); }} />;
  if (out) return <Sheet title={out.title} onClose={onClose}>{out.md === null ? <Skeleton rows={3} h={70} /> : <><Markdown text={out.md} /><button className="btn" style={{ marginTop: 16 }} onClick={async () => { if (await copy(out.md!)) toast('Copied'); }}><Copy size={18} />Copy</button></>}</Sheet>;
  return <Sheet title="Message" onClose={onClose}>{pics.length > 1 && <div className="picks" role="group" aria-label="Which image">{pics.map((p, i) => <button key={p.id} aria-label={`Image ${i + 1}, ${p.name}`} aria-pressed={i === at} onClick={() => setAt(i)}><img src={`/api/files/${p.id}/thumb?w=160`} alt="" /></button>)}</div>}<div className="list">
    {pic && <><Item icon={Copy} on={() => { void copyImage(pic); onClose(); }}>Copy image</Item><Get files={[pic]} on={keep}>Download image</Get></>}{pics.length > 1 && <Get icon={Images} files={pics} on={keep}>{`Download all ${pics.length} images`}</Get>}{files.filter((x) => x.kind !== 'image').map((f) => <Fragment key={f.id}>{f.kind === 'video' && <Item icon={Copy} on={() => { void copyVideo(f); onClose(); }}>{films > 1 ? `Copy ${f.name}` : 'Copy video'}</Item>}<Get files={[f]} on={keep}>{`Download ${f.name}`}</Get></Fragment>)}
    {m.text && <Item icon={Copy} on={async () => { if (await copy(m.text)) toast('Copied'); onClose(); }}>Copy text</Item>}{onReply && <Item icon={CornerUpLeft} on={() => { flushSync(onClose); onReply(m.id); }}>Reply to this</Item>}{m.text && <><Item icon={Shapes} on={() => void explain('diagram', 'As a diagram')}>Draw it as a diagram</Item><Item icon={FileText} on={() => void explain('short', 'In short')}>Make it shorter</Item><Item icon={Languages} on={() => void explain('mine', 'In my language')}>Put it in my language</Item><Item icon={Languages} on={() => void explain('english', 'In English')}>Put it in English</Item></>}{topicId && m.text && <Item icon={Clock} on={() => setWhen(true)}>Remind me later</Item>}</div></Sheet>;
}

const Row = ({ icon: Icon, label, hint, on, set }: { icon: typeof Pin; label: string; hint?: string; on: boolean; set: (v: boolean) => void }) => <div className="row"><Icon size={21} color="var(--accent-ink)" /><span className="mid"><b>{label}</b>{hint && <span className="sm muted">{hint}</span>}</span><Switch on={on} label={label} set={set} /></div>;
/** Things that will happen by themselves, each with its own way out. */
function Waiting({ title, rows, cancel }: { title: string; rows: { id: string; text: string; at: number }[]; cancel: (id: string) => void }) {
  return rows.length ? <div><h3 style={{ marginBottom: 8 }}>{title}</h3><div className="list">{rows.map((x) => <div key={x.id} className="row"><span className="mid"><b className="clip">{x.text}</b><span className="sm muted">{full(x.at)}</span></span><button className="ib" aria-label={`Cancel ${x.text.slice(0, 40)}`} onClick={() => cancel(x.id)}><X size={20} /></button></div>)}</div></div> : null;
}
interface Session { id: string; title: string | null; startedAt: number; lastAt: number; count: number; current: boolean }
function Sessions({ topic, onClose }: { topic: Topic; onClose: () => void }) {
  const { data, error, reload } = useLoad(() => api<Session[]>(`/api/topics/${E(topic.id)}/sessions`), [topic.id]); const [all, setAll] = useState(false); const [sure, setSure] = useState(false); const [busy, setBusy] = useState(false);
  const who = whoIn(topic); const fresh = async () => { setBusy(true); const r = await attempt(api<{ note: string }>(`/api/topics/${E(topic.id)}/fresh`, { method: 'POST' })); setBusy(false); if (r) { toast(r.note || `Fresh start. ${who} begins with a clean page here.`); onClose(); void loadFeed(topic.id); void loadTurn(topic.id); } };
  return <div><h3 style={{ marginBottom: 8 }}>Sessions</h3>{!data ? (error ? <p className="sm muted">Could not load the older ones. <button className="btn" data-v="quiet" data-s="sm" onClick={reload}>Try again</button></p> : <Skeleton rows={2} h={56} />) : data.length > 0 && <div className="list">{(all ? data : data.slice(0, 4)).map((x) => { const inside = <><span className="mid"><b className="clip">{x.title || `Started ${day(x.startedAt)}`}</b><span className="sm muted">{x.current ? 'Now' : `Last used ${day(x.lastAt)}`}, {x.count} {x.count === 1 ? 'message' : 'messages'}</span></span>{x.current ? <Check size={20} color="var(--accent-ink)" aria-label="Open now" /> : <ChevronRight size={20} className="muted" />}</>; return x.current ? <div key={x.id} className="row">{inside}</div> : <button key={x.id} className="row" onClick={() => { onClose(); go(`/t/${E(topic.id)}?session=${E(x.id)}`); }}>{inside}</button>; })}{!all && data.length > 4 && <button className="row" onClick={() => setAll(true)}><ChevronDown size={20} color="var(--accent-ink)" />Show {data.length - 4} older</button>}</div>}
    {topic.kind !== 'app' && topic.kind !== 'pa' && (topic.kind !== 'bot' || topic.sessionId) && <button className="btn" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => setSure(true)}><SquarePen size={19} />{busy ? 'Starting fresh' : 'Start fresh here'}</button>}
    {sure && <Confirm text={`${who} starts with a clean page ${topic.kind === 'bot' ? 'here and in Hermes Desktop' : `in ${topic.name}, here and in Telegram`}, and no longer has this conversation in mind. The messages stay under Sessions.${topic.turn !== 'idle' ? ` What ${who} is working on now stops.` : ''}`} yes="Start fresh" onYes={() => void fresh()} onClose={() => setSure(false)} />}
  </div>;
}
/** The newest things shared in this chat, a click away. */
function Peek({ topic }: { topic: Topic }) {
  const { data } = useLoad(() => api<{ items: FileItem[] }>(`/api/files?limit=12&topicId=${E(topic.id)}`), [topic.id, topic.file?.id], `peek:${topic.id}`); const [open, setOpen] = useState<FileItem | null>(null); const all = data?.items.filter((f) => !f.missing) ?? [];
  const pics = all.filter((f) => f.kind === 'image' || f.kind === 'video').slice(0, 6); const rest = all.filter((f) => !pics.includes(f) && f.kind !== 'image' && f.kind !== 'video').slice(0, 3); if (!pics.length && !rest.length) return null;
  return <section><div className="headline"><h2>Files</h2><a className="sm" {...link(`/files?topic=${E(topic.id)}`)}>See all</a></div>
    {pics.length > 0 && <div className="peek">{pics.map((f) => <button key={f.id} className="tile" aria-label={`Open ${f.name}`} title={f.name} onClick={() => setOpen(f)}><img data-file={f.id} src={`/api/files/${f.id}/thumb?w=360`} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} />{f.kind === 'video' && <span className="pl"><Play size={18} fill="currentColor" /></span>}</button>)}</div>}
    {rest.length > 0 && <div className="list">{rest.map((f) => { const inside = <><FileText size={19} className="muted" /><span className="mid clip">{f.name}</span></>; return f.url ? <a key={f.id} className="row" href={f.url} title={f.name} target="_blank" rel="noopener noreferrer">{inside}</a> : <button key={f.id} className="row" title={f.name} onClick={() => setOpen(f)}>{inside}</button>; })}</div>}
    {open && <Gallery key={open.id} file={open} near={[...pics].reverse()} topicId={topic.id} onClose={() => setOpen(null)} />}</section>;
}
function TopicInfo({ id, onClose, side }: { id: string; onClose: () => void; /** Beside the chat, not over it. */ side?: boolean }) {
  const t = useApp((s) => s.topics?.find((x) => x.id === id))!; const [name, setName] = useState(t.name); const [brief, setBrief] = useState<string | null | undefined>(undefined);
  const { data: rules } = useLoad(() => api<{ text: string | null; lockedTo: string | null }>(`/api/topics/${E(id)}/rules`), [id]); const { data: later, reload } = useLoad(() => api<{ id: string; text: string; sendAt: number }[]>(`/api/topics/${E(id)}/scheduled`), [id]); const { data: reminders, reload: again } = useLoad(() => api<{ id: string; topicId: string; text: string; at: number }[]>('/api/reminders'), [id]);
  const patch = (p: object, ok?: string) => attempt(api(`/api/topics/${E(id)}`, { method: 'PATCH', json: p }), ok);
  const drop = async (path: string, then: () => void) => { await attempt(api(path, { method: 'DELETE' }), 'Cancelled'); then(); };
  const cat = useApp((s) => s.me?.settings.categories?.find((c) => c.id === t.category)); const Line = ({ icon: I, label, value, on }: { icon: typeof Pin; label: string; value?: string; on: () => void }) => <button className="row" onClick={on}><I size={21} color="var(--accent-ink)" /><span className="mid"><b>{label}</b></span>{value && <span className="muted clip">{value}</span>}<ChevronRight size={20} className="muted" /></button>;
  const all = <div className="tinfo-in">
    {side && <Peek topic={t} />}{brief === undefined ? <button className="btn" data-v={side ? undefined : 'primary'} onClick={async () => { setBrief(null); const r = await attempt(api<{ markdown: string }>(`/api/topics/${E(id)}/brief`)); setBrief(r?.markdown); }}><BookText size={20} />Catch me up</button> : brief === null ? <Skeleton rows={2} h={50} /> : <Markdown text={brief} />}
    <div className="list"><Row icon={Pin} label="Keep at the top" on={t.pinned} set={(v) => void change(id, { pinned: v })} />{Line({ icon: Folder, label: 'Category', value: cat?.name ?? 'None', on: () => ask({ chat: id, part: 'category' }) })}<Row icon={BellOff} label="Mute" hint="Approvals still come through" on={t.muted} set={(v) => void change(id, { muted: v })} />{!t.group && <Row icon={NotebookPen} label="Notes only" hint={`Saved here, ${whoIn(t)} does not reply`} on={t.notesOnly} set={(v) => void patch({ notesOnly: v })} />}{!side && Line({ icon: FolderOpen, label: 'Files from this chat', on: () => go(`/files?topic=${E(id)}`) })}{t.bot && Line({ icon: Info, label: 'About this bot', on: () => go(`/bots/${E(t.bot!.id)}`) })}</div>
    <Waiting title="Sending later" rows={(later ?? []).map((x) => ({ ...x, at: x.sendAt }))} cancel={(x) => void drop(`/api/scheduled/${x}`, reload)} /><Waiting title="Reminders" rows={(reminders ?? []).filter((x) => x.topicId === id)} cancel={(x) => void drop(`/api/reminders/${x}`, again)} />
    {t.group ? <Members t={t} /> : <Sessions topic={t} onClose={onClose} />}
    <form style={{ display: 'flex', gap: 8, alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); void patch({ name }, t.group ? 'Renamed' : 'Renamed in this app'); }}><label className="f" style={{ flex: 1 }}>{t.group ? 'Group name' : 'Name in this app'}<input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label><button className="btn" style={{ minHeight: 48 }} disabled={!name.trim() || name === t.name}>Save</button></form>
    {rules?.text && <details><summary style={{ fontWeight: 640, cursor: 'pointer', minHeight: 44 }}>Rules Hermes follows here</summary><div className="sm"><Markdown text={rules.text} /></div></details>}
    {!stays(t) && <div className="partings"><button className="btn" onClick={() => { onClose(); void archive(t); }}><Archive size={18} />Archive</button>{(t.kind !== 'bot' || t.sessionId) && <button className="btn" data-v="danger" onClick={() => ask({ chat: id, part: 'delete' })}><Trash2 size={18} />{parting(t).word}</button>}</div>}
  </div>;
  return side ? all : <Sheet title={t.name} onClose={onClose}>{all}</Sheet>;
}
