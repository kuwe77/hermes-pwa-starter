import '@fontsource-variable/google-sans-flex/wdth.css';
import './room.css';
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { AudioLines, ChevronRight, FileText, Image, LayoutGrid, Play, Plug, Search, type LucideIcon } from 'lucide-react';
import type { Bot, Card, Settings, Topic } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { register } from '../../lib/design.ts';
import { jump } from '../../lib/jump.ts';
import { returned } from '../../lib/place.ts';
import { go, link, useCardParam, useWide } from '../../lib/router.ts';
import { useApp } from '../../lib/store.ts';
import { clock, full, took, when } from '../../lib/time.ts';
import { CardView, Snooze } from '../../ui/CardView.tsx';
import { Bar, Screen, Skeleton, Trouble } from '../../ui/kit.tsx';
import { Stack } from '../../ui/Stack.tsx';
import { Thumb } from '../../ui/Thumb.tsx';
import { Gallery } from '../../ui/Album.tsx';
import { EventRow } from '../../screens/Events.tsx';
import { asks, CallKey, FirstChat, HomeKeys, NewKey, PutAway, rowTo, Signs, topicTo, useAsks, useSays } from '../../screens/Home.tsx';
import { inCat, listed, openCat, useCats } from '../../lib/chats.ts';
import { CatFoot, CatKeys, MoreKey } from '../../ui/ChatMenu.tsx';
import { LimitsKey } from '../../ui/Limits.tsx';
import { UpdateBar } from '../../ui/UpdateBar.tsx';
import { Crowd } from '../../ui/Mark.tsx';
import { TheMac, usePlaces } from '../../screens/More.tsx';
import { useToday } from '../../screens/Today.tsx';
import { DayLine } from '../../ui/DayLine.tsx';
import { JUMP_KEY } from '../../ui/Desk.tsx';
import { DesignKey, type Design } from '../index.tsx';
import { isOn, many, PLACES, useNews, type Frame } from '../nav.ts';
import { cast, CLAY, fresh, Head, type Look, type Mood } from './Head.tsx';

const E = encodeURIComponent; const DAY = 864e5;

// One list of bots for the whole page: every head on it asks who looks like what, and the computer should be asked once.
let team: Bot[] | null = null; let tried = false; let asked = ''; const told = new Set<() => void>(); const hear = (f: () => void) => { told.add(f); return () => { told.delete(f); }; };
export function useBots() {
  const tick = useApp((s) => (s.me ? `${s.botTick}:${s.synced}` : ''));
  useEffect(() => { if (!tick) { team = null; tried = false; asked = ''; return; } if (asked === tick) return; asked = tick; api<Bot[]>('/api/bots').then((b) => { team = b; }, () => { if (asked === tick) asked = ''; }).finally(() => { tried = true; told.forEach((f) => f()); }); }, [tick]);
  return useSyncExternalStore(hear, () => team, () => team);
}
const NONE: Record<string, string> = {}; let casting: { key: unknown[]; all: Map<string, Look> } | null = null;
function useAll() { useBots(); const topics = useApp((s) => s.topics); const known = useApp((s) => s.me?.settings.heads) ?? NONE; const key = [topics?.map((t) => `${t.id} ${t.name} ${t.lockedTo}`).join('|'), team, known]; if (!casting || casting.key.some((k, i) => k !== key[i])) casting = { key, all: cast(topics ?? [], team?.map((b) => b.id), known) }; return casting.all; }
/** Who looks like what. Everyone keeps one head everywhere in the app. */
export function useCast() { const all = useAll(); return (id: string): Look => all.get(id) ?? (id.startsWith('bot:') ? 'general' : 'hermes'); }
/** A head given for the first time is kept on the computer, so it is the same on the phone and stays when others come and go. */
export function useKeep() {
  const all = useAll(); const topics = useApp((s) => s.topics); const known = useApp((s) => s.me?.settings.heads); const signed = useApp((s) => !!s.me && s.synced > 0); /* not from what the phone remembers */ const sent = useRef(''); const ready = signed && tried && team && topics?.length;
  useEffect(() => { if (!ready) return; const heads = fresh(all, topics, known); const key = Object.keys(heads).join(); if (!key || sent.current === key) return; sent.current = key; api<Settings>('/api/settings', { method: 'PATCH', json: { heads } }).then((r) => useApp.setState((s) => (s.me ? { me: { ...s.me, settings: r } } : {})), () => { sent.current = ''; }); }, [ready, all, known]);
}
export const late = (id: string) => [...id].reduce((a, c) => a + c.charCodeAt(0), 0);

const Wing = () => <svg className="wing" viewBox="0 0 57 37" fill="currentColor" aria-hidden="true"><path d="M0 0C5 4.2 10 5 16 5H40C50 5 57 12 57 21S50 37 40 37H31C27 37 25 34.5 25 31H37.5a2 2 0 0 0 0-4H22C17.5 27 14 24.5 12.5 20.5H37.5a2 2 0 0 0 0-4H17C8 16.5 2 10 0 0Z" /></svg>;
/** The little mark after the slash: is this a bot, or a chat with one? */
export const Kind = ({ bot, word }: { bot?: boolean; word?: string }) => <span className="kind" data-bot={bot || undefined}><i aria-hidden="true">/</i><span>{word ?? (bot ? 'Bot' : 'Session')}</span></span>;
const Say = ({ children }: { children: string }) => <p className="ask">{children}</p>;

const KINDS: Record<string, LucideIcon> = { image: Image, video: Play, audio: AudioLines };
export type Filed = NonNullable<Topic['file']>;
/** Names made up by a machine say nothing, so those files go by what they are. */
export const fileName = (f: Pick<Filed, 'name' | 'kind'>) => { const base = f.name.replace(/\.[a-z0-9]{1,5}$/i, ''); const odd = /generated|^[0-9a-f-]{16,}$|^(img|image|photo|screenshot)[_-]/i.test(base); return odd ? ({ image: 'Picture', video: 'Video', audio: 'Audio' }[f.kind] ?? 'File') : f.name.replace(/-[0-9a-f]{12,}(?=\.[a-z0-9]+$)/i, ''); };
export function Chip({ f, open }: { f: Filed; open: (f: Filed) => void }) {
  const I = KINDS[f.kind] ?? FileText; const pic = f.kind === 'image' && !/svg/.test(f.mime); const [, stem, ext] = fileName(f).match(/^(.*?)(\.[a-z0-9]{1,5})?$/i)!;
  return <button className="filed" data-pic={pic || undefined} aria-label={`Open ${f.name}`} onClick={() => open(f)}>{pic ? <Thumb id={f.id} w={120} onBad={(el) => { el.style.visibility = 'hidden'; }} /> : <I size={20} strokeWidth={1.8} />}<span><b className="clip">{stem}</b>{ext}</span></button>;
}
/** Filled by Hermes' own list when it keeps one. Without a list nobody knows how much is left, so the bar only shows that it is moving. */
export function Progress({ id }: { id: string }) {
  const plan = useApp((s) => s.topics?.find((t) => t.id === id)?.plan); const now = plan ? Math.min(plan.total, plan.done) : 0;
  return plan ? <span className="going" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={plan.total} aria-valuenow={now}><i style={{ width: `${Math.max(4, (now / plan.total) * 100)}%` }} /></span> : <span className="going" data-open="" role="progressbar" aria-label="Working"><i /></span>;
}

/** One line of the room: a head, who it is, what it last said, and the thing they can do about it. */
function One({ t, crowd = t?.kind === 'group' ? t.id : undefined, look, mood, fresh = 0, to, name, bot, word, under, signs, run, says, children, here, seed, pick }: { /** The chat this row is, for its options. */ t?: Topic; /** A group, which has the heads of all who are in it. */ crowd?: string; look: Look; mood: Mood; /** How many new things are inside. */ fresh?: number; to?: string; name: string; bot?: boolean; word?: string; /** Small print under the head. */ under?: ReactNode; /** Muted, pinned and the like, after the name. */ signs?: ReactNode; /** What it is doing right now, above a question that waits on them. */ run?: ReactNode; says?: ReactNode; children?: ReactNode; here?: boolean; seed: string; /** What a press on the row does instead of going to `to`. */ pick?: () => void }) {
  return <article className="one" data-chat={t?.id} data-ask={mood === 'ask' || undefined} data-here={here || undefined} data-new={fresh > 0 || undefined} style={{ '--clay': CLAY[look] } as CSSProperties}><div className="face1">{crowd ? <Crowd id={crowd} size={62} /> : <Head look={look} mood={mood} fresh={fresh > 0} size={64} late={late(seed)} />}{fresh > 0 && <span className="unread" aria-label={`${fresh} new`}>{many(fresh)}</span>}{under && <span className="under">{under}</span>}</div><div className="mid"><p className="who">{to ? <a data-stop="" aria-current={here ? 'page' : undefined} {...link(to)} {...(pick && { onClick: (e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); pick(); } })}><b>{name}</b></a> : <b>{name}</b>} <Kind bot={bot} word={word} />{signs && <span className="signs">{signs}</span>}</p>{run}{says && <p className="says">{says}</p>}{children && <div className="do">{children}</div>}</div>{t && <MoreKey t={t} />}</article>;
}
const canWait = (c: Card) => c.state === 'open' || c.state === 'late' || c.state === 'failed';
/** What a card says in one line. One that may or may not have gone out says so before anything else. */
export const words = (c: Card) => (c.state === 'unknown' ? `Not confirmed: ${c.title}` : c.state === 'failed' ? `Did not work: ${c.title}` : c.state === 'working' ? `On it: ${c.title}` : c.title);
/** The sheet keeps the card they tapped, even if another one takes its place in the row meanwhile. */
export const Answer = ({ c, more = 0, review, at = '/inbox' }: { c: Card; more?: number; review?: () => void; at?: string }) => { const [later, setLater] = useState<Card | null>(null); return <>{c.state !== 'working' && <button className="btn" data-v="primary" data-s="sm" aria-label={`Review ${c.title}`} onClick={review ?? (() => go(`${at}?card=${E(c.id)}`))}>Review</button>}{canWait(c) && <button className="btn" data-v="line" data-s="sm" aria-label={`Later, ${c.title}`} onClick={() => setLater(c)}>Later</button>}{more > 0 && <a className="sm more" {...link(at)}>{more} more</a>}{later && <Snooze card={later} onClose={() => setLater(null)} />}</>; };
const kindOf = (t?: Topic) => (t?.kind === 'group' ? 'Group' : undefined); const crowdOf = (id?: string | null) => (id?.startsWith('group:') ? id : undefined);
function Session({ t, look, held, here, open }: { t: Topic; look: Look; held: Card[]; here: boolean; open: (f: Filed) => void }) {
  const says = useSays(t); const c = held[0]; const busy = t.turn === 'working'; const isBot = t.kind === 'bot' || t.kind === 'dm'; const file = t.file && Date.now() - t.file.at < 2 * DAY ? t.file : null; const plan = t.plan;
  const mood: Mood = t.bot?.paused ? 'off' : t.turn === 'waiting' ? 'ask' : busy ? 'busy' : c ? 'ask' : t.unread ? 'look' : t.last?.role === 'assistant' && Date.now() - t.last.at < DAY ? 'glad' : 'look';
  return <One t={t} look={look} mood={mood} fresh={t.unread} seed={t.id} here={here} to={rowTo(t)} name={t.name} bot={isBot} word={kindOf(t)} run={c && (busy || t.turn === 'queued') && <><p className="says">{says}</p>{busy && <div className="do"><Progress id={t.id} /></div>}</>} says={c ? words(c) : says} signs={t.lockedTo || t.notesOnly || t.muted || t.pinned ? <Signs t={t} /> : undefined} under={<>{busy && plan ? <span data-num>{plan.done} of {plan.total}</span> : t.last && !busy ? <time>{when(t.last.at)}</time> : null}</>}>
    {c ? <Answer c={c} more={held.length - 1} at={t.kind === 'pa' ? '/pa' : undefined} /> : t.turn === 'waiting' ? <a className="btn" data-v="primary" data-s="sm" {...link(topicTo(t.id))}>Answer</a> : busy ? <Progress id={t.id} /> : file ? <Chip f={file} open={open} /> : null}</One>;
}

/** The list of everyone: bots and sessions together. */
function Room({ topic = null, path = '/', desk }: { topic?: string | null; path?: string; /** Beside the rail, which has the mark and the other keys. */ desk?: boolean }) {
  const topics = useApp((s) => s.topics); const bots = useBots(); const look = useCast(); const { all } = useAsks(); const every = useApp((s) => s.open); const { cats, now } = useCats(); const list = useRef<HTMLDivElement>(null); const top = () => list.current?.scrollTo({ top: 0, behavior: 'smooth' }); const [file, setFile] = useState<Filed | null>(null);
  const held = useMemo(() => { const m = new Map<string, Card[]>(); const known = new Set(topics?.map((t) => t.id)); for (const c of all) { const k = c.topicId && known.has(c.topicId) ? c.topicId : 'dm'; m.set(k, [...(m.get(k) ?? []), c]); } const pa = every?.filter((c) => c.source === 'pa') ?? []; const its = topics?.find((t) => t.kind === 'pa'); if (its && pa.length) m.set(its.id, pa); return m; }, [topics, all, every]);
  const busy = (t: Topic) => t.turn === 'working' || t.turn === 'queued'; const needs = (t: Topic) => (held.has(t.id) && t.kind !== 'pa') || t.turn === 'waiting';
  // What they pinned, then what waits on them, then what is moving, then the rest by when it last had something to say.
  const rows = inCat(listed(topics) ?? [], now).map((t) => ({ at: t.last?.at ?? 0, rank: (t.pinned ? 4 : 0) + (needs(t) ? 2 : busy(t) ? 1 : 0), t })).sort((a, b) => b.rank - a.rank || b.at - a.at);
  const sessions = topics?.filter((t) => t.kind !== 'dm' && t.kind !== 'bot' && t.kind !== 'group' && !t.away).length ?? 0; const groups = topics?.filter((t) => t.kind === 'group' && !t.away).length ?? 0;
  // Questions with no chat to sit in still get a row.
  const lost = topics && !topics.some((t) => t.id === 'dm') ? held.get('dm') ?? [] : [];
  return <section className="screen room-home">{desk ? <header className="bar" data-root=""><h1>Chats</h1><LimitsKey /><NewKey /></header> : <header className="bar" data-root=""><h1><Wing /><span>Hermes</span></h1><HomeKeys /></header>}
    <div className="lid-top">{desk && <button className="find" aria-label="Search and jump" aria-keyshortcuts="Meta+K Control+K" onClick={() => jump()}><Search size={17} /><span>Jump to anything</span><kbd>{JUMP_KEY}</kbd></button>}<div className="tallies"><p className="tally" data-num>{topics ? [bots && `${bots.length} ${bots.length === 1 ? 'bot' : 'bots'}`, `${sessions} ${sessions === 1 ? 'session' : 'sessions'}`, groups > 0 && `${groups} ${groups === 1 ? 'group' : 'groups'}`].filter(Boolean).join(' · ') : ' '}</p>{!desk && <LimitsKey />}</div>{cats.length > 0 && <div className="tabset" role="group" aria-label="Show"><button aria-pressed={!now} onClick={() => { openCat(''); top(); }}>All</button><CatKeys onPick={top} /></div>}</div>
    <div className="scroll" ref={list}><div className="talk">{lost[0] && !now && <One look="hermes" mood="ask" seed="lost" name="Hermes" bot says={words(lost[0])}><Answer c={lost[0]} more={lost.length - 1} /></One>}
        {!topics ? <Skeleton rows={5} h={92} /> : rows.length ? <nav className="ones" aria-label="Topics" data-walk="">{rows.map(({ t }) => <Session key={t.id} t={t} look={look(t.id)} held={held.get(t.id) ?? []} open={setFile} here={t.id === topic || (t.kind === 'pa' && path === '/pa')} />)}</nav> : lost[0] || now ? null : <FirstChat />}
        {topics && <CatFoot n={rows.length} />}{topics && !now && <PutAway n={rows.length} />}</div></div><UpdateBar />{file && <Gallery key={file.id} file={file} topicId={topics?.find((t) => t.file?.id === file.id)?.id} onClose={() => setFile(null)} />}</section>;
}

function Dock({ path, topic, waiting }: { path: string; topic: string | null; waiting: number }) {
  const fresh = useNews(); const tab = ([to, l, I]: (typeof PLACES)[number]) => <a key={to} aria-current={isOn(to, path, topic) ? 'page' : undefined} {...link(to)}><I size={25} strokeWidth={1.8} />{l}{to === '/inbox' && waiting > 0 && <span className="count">{many(waiting)}</span>}{to === '/more' && fresh && <span className="count new"><span className="vh">Update ready</span></span>}</a>;
  return <nav data-dock="" className="rdock" aria-label="Main">{tab(PLACES[0])}<div>{PLACES.slice(1).map(tab)}</div></nav>;
}
/** What stands beside the page on a big screen. Empty: the page brings its own list, or wants the whole width. Null: whatever was there. */
type Side = 'chats' | 'more' | '';
export const sideOf = (path: string, topic: string | null): Side | null => (/^\/bots\/./.test(path) ? null : path === '/' || topic || /^\/(archive|share)/.test(path) ? 'chats' : isOn('/more', path, topic) ? 'more' : '');
/** Down the left of a big screen: every main page, and the two keys that belong to the whole app. */
function Rail({ path, topic, waiting, chats }: { path: string; topic: string | null; waiting: number; chats: boolean }) {
  const fresh = useNews();
  const on = (to: string) => (to === '/' ? chats : isOn(to, path, topic) && !chats);
  return <nav className="rail" aria-label="Main"><a className="flag" aria-label="Hermes" {...link('/')}><Wing /></a><div>{PLACES.map(([to, l, I]) => <a key={to} aria-current={on(to) ? 'page' : undefined} {...link(to)}><I size={22} strokeWidth={1.8} /><span>{l}</span>{to === '/inbox' && waiting > 0 && <span className="count">{many(waiting)}</span>}{to === '/more' && fresh && <span className="count new"><span className="vh">Update ready</span></span>}</a>)}</div><CallKey /><DesignKey /></nav>;
}
/** Everything under More as a list that stays, so going from one to the next is one click. */
function Places({ path }: { path: string }) {
  const places = usePlaces(); const all: [LucideIcon, string, string, string, boolean?][] = [[LayoutGrid, 'Overview', 'The team and your computer', '/more'], ...places.slice(0, -1), [Plug, 'Plugins', 'What Hermes can use', '/plugins'], ...places.slice(-1)];
  return <section className="screen"><header className="bar" data-root=""><h1>More</h1></header><div className="scroll"><nav className="mrows" aria-label="More" data-walk="">{all.map(([I, l, h, to, bad]) => <a key={to} data-stop="" aria-current={path.startsWith(to) || (to === '/plugins' && path === '/marketplace') ? 'page' : undefined} {...link(to)}><I size={21} strokeWidth={1.8} /><span><b>{l}</b><span className="sm muted clip" data-bad={bad || undefined}>{h}</span></span></a>)}</nav></div></section>;
}
const First = () => <Room />;
function RoomFrame({ path, topic, wide, banner, bare, waiting }: Frame) {
  useKeep();
  // The page sits at the same spot in both layouts, so turning the phone never throws away what is open on it.
  // A bot's page opens from the chats and from More, so it keeps the list they came from.
  const was = useRef<Side>('chats'); const now = sideOf(path, topic); const side: Side = now ?? (was.current || 'chats'); was.current = side;
  return <div className="app room" data-note={banner ? true : undefined} data-bare={bare || undefined} data-col={wide && side ? '' : undefined}>{wide && banner}
    {wide && <Rail path={path} topic={topic} waiting={waiting} chats={side === 'chats'} />}{wide && side && <aside className="rside">{side === 'more' ? <Places path={path} /> : <Room topic={topic} path={path} desk />}</aside>}
    <main>{!wide && banner}<Stack wide={wide} rest={waiting ? <Asks beside /> : <Day />} list={First} /></main>{!wide && <Dock path={path} topic={topic} waiting={waiting} />}</div>;
}

/** Everything waiting on them: the first one is open to answer, the rest wait behind it as lines. */
function Asks({ beside }: { /** The chats already stand beside it. */ beside?: boolean }) {
  const wide = useWide();
  const { all: now, ready } = useAsks(); const want = useCardParam(); const every = useApp((s) => s.open); const topics = useApp((s) => s.topics); const look = useCast(); const extra = every?.find((c) => c.id === want); const all = extra && !now.includes(extra) ? [extra, ...now] : now;
  const order = [...all].sort((a, b) => Number(asks(b)) - Number(asks(a)) || a.createdAt - b.createdAt);
  // The open one stays until it is answered or they pick another; a new question joins the line.
  const front = useRef<{ want: string | null; due: string | null; id?: string }>({ want: null, due: null }); const f = front.current; if (f.want !== want) { f.want = want; f.due = want; } if (f.due && order.some((c) => c.id === f.due)) { f.id = f.due; f.due = null; }
  const first = order.find((c) => c.id === f.id) ?? order[0]; f.id = first?.id; const rest = order.filter((c) => c !== first); const from = (c: Card) => topics?.find((t) => t.id === c.topicId); const who = (c: Card) => { const t = from(c); return { crowd: crowdOf(t?.id), look: look(t?.id ?? 'dm'), name: t?.name ?? 'Hermes', bot: !t || t.kind === 'dm' || t.kind === 'bot', to: t && topicTo(t.id) }; };
  const top = useRef<HTMLDivElement>(null); const [, again] = useReducer((n: number) => n + 1, 0); const up = () => top.current?.closest('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); useEffect(() => { if (want && !returned()) up(); }, [want]);
  // The address may already name this card, from before they put it off.
  const pick = (c: Card) => { front.current = { want: c.id, due: null, id: c.id }; go(`/inbox?card=${E(c.id)}`, true); again(); up(); };
  if (wide && !beside && first) return <div className="duo"><section className="screen"><Bar title="Needs you" sub={`${order.length} ${order.length === 1 ? 'thing is' : 'things are'} waiting`} /><div className="scroll"><nav className="ones" aria-label="Waiting on you" data-walk="">{order.map((c) => <One key={c.id} {...who(c)} to={`/inbox?card=${E(c.id)}`} pick={() => pick(c)} here={c === first} mood={c.state === 'working' ? 'busy' : 'ask'} seed={c.id} says={words(c)} under={<time>{when(c.createdAt)}</time>} />)}</nav></div></section>
    <section className="screen"><Bar title={who(first).name} sub={first.state === 'working' ? 'On it.' : `Asked ${full(first.createdAt)}`}>{who(first).to && <a className="btn" data-v="quiet" data-s="sm" {...link(who(first).to!)}>Open chat</a>}</Bar><div className="scroll"><div className="pad"><div className="col"><div className="opened" ref={top}><One {...who(first)} mood={first.state === 'working' ? 'busy' : first.state === 'open' ? 'ask' : 'look'} seed={first.id} says={first.state === 'working' ? 'On it.' : asks(first) && first.state === 'open' ? 'I stopped here until you answer.' : 'When you have a minute.'} /><CardView key={first.id} card={first} /></div></div></div></div></section></div>;
  return <Screen bar={<Bar title="Needs you" sub={ready ? (order.length ? `${order.length} ${order.length === 1 ? 'thing is' : 'things are'} waiting` : 'Nothing is waiting') : ' '} />}><div className="talk">{!ready ? <Skeleton rows={3} h={120} /> : <><Say>What needs me?</Say>
    {first ? <div className="opened" ref={top}><One {...who(first)} mood={first.state === 'working' ? 'busy' : first.state === 'open' ? 'ask' : 'look'} seed={first.id} says={first.state === 'working' ? 'On it.' : asks(first) && first.state === 'open' ? 'I stopped here until you answer.' : 'When you have a minute.'} /><CardView key={first.id} card={first} /></div> : <One look="hermes" mood="glad" seed="none" name="Hermes" bot says="Nothing. Questions stay here until you answer them." />}
    {rest.length > 0 && <div className="ones">{rest.map((c) => <One key={c.id} {...who(c)} to={undefined} mood="ask" seed={c.id} says={words(c)} under={<time>{when(c.createdAt)}</time>}><Answer c={c} review={() => pick(c)} /></One>)}</div>}</>}</div></Screen>;
}

/** Today, told by the ones who did it. */
function Day() {
  const wide = useWide(); const { data, error, reload, n, line, now } = useToday(); const topics = useApp((s) => s.topics); const look = useCast(); const r = data?.runs; const done = data ? [...data.day].filter((x) => x.kind === 'ok').reverse() : []; const { all } = useAsks();
  return <Screen lay="day" bar={<Bar title={data?.greeting ?? 'Today'} sub={line} />}><div className="talk">{error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton rows={4} h={110} /> : <><Say>How is today?</Say>{wide && data.day.length > 0 && <DayLine runs={data.day} start={data.dayStart} />}<div className="ones">
    {n > 0 && <One crowd={crowdOf(all[0]?.topicId)} look={look(all[0]?.topicId ?? 'dm')} mood="ask" seed="n" name={topics?.find((t) => t.id === all[0]?.topicId)?.name ?? 'Hermes'} bot={!all[0]?.topicId || all[0].topicId === 'dm' || all[0].topicId.startsWith('bot:')} says={all[0] && words(all[0])}>{all[0] && <Answer c={all[0]} more={n - 1} />}</One>}
    {data.working.map((w) => <One key={w.topicId} crowd={crowdOf(w.topicId)} word={w.topicId.startsWith('group:') ? 'Group' : undefined} look={look(w.topicId)} mood="busy" seed={w.topicId} to={topicTo(w.topicId)} name={w.name} bot={w.topicId === 'dm' || w.topicId.startsWith('bot:')} says={`Working for ${took(now - w.since)}.`}><Progress id={w.topicId} /></One>)}
    {data.failed.length > 0 && <One look="hermes" mood="look" seed="f" name="Hermes" bot says={`${data.failed.length} ${data.failed.length === 1 ? 'job' : 'jobs'} failed.`}><div className="told">{data.failed.slice(0, 8).map((x) => <a key={x.id} {...link(`/crons/${E(x.cronId)}`)}><time data-num>{clock(x.startedAt)}</time><span><b>{x.cronName}</b><span className="sm bad wrap2">{x.preview || 'Failed'}</span></span></a>)}</div></One>}
    <One look="hermes" mood="glad" seed="d" name="Hermes" bot says={r && r.total > 0 ? <span data-num>{r.ok} {r.ok === 1 ? 'job' : 'jobs'} sent something. {r.silent} had nothing to report.{!data.failed.length && ' None failed.'}</span> : 'Nothing has run yet today.'}>{done.length > 0 && <div className="told">{done.slice(0, 8).map((x) => <a key={x.id} {...link(`/crons/${E(x.cronId)}`)}><time data-num>{clock(x.at)}</time><b>{x.name}</b></a>)}</div>}</One>
    {data.next.length > 0 && <One look="hermes" mood="look" seed="u" name="Hermes" bot says={when(data.next[0].at) === clock(data.next[0].at) ? `Next at ${clock(data.next[0].at)}.` : `Next: ${full(data.next[0].at)}.`}><div className="told">{data.next.map((x) => <a key={x.cronId + x.at} {...link(`/crons/${E(x.cronId)}`)}><time data-num>{clock(x.at)}</time><span><b>{x.name}</b>{when(x.at) !== clock(x.at) && <span className="sm muted day2">{when(x.at)}</span>}</span></a>)}</div></One>}</div>
    {data.events.length > 0 && <section className="sect"><h2>Latest updates</h2><div className="list">{data.events.slice(0, 5).map((e) => <EventRow key={e.id} e={e} />)}</div></section>}</>}</div></Screen>;
}

function Rest() {
  const wide = useWide(); const places = usePlaces(); const bots = useBots(); const look = useCast();
  return <Screen bar={<Bar title={wide ? 'Overview' : 'More'} />}><nav className="crewline" aria-label="Bots">{bots?.map((b) => <a key={b.id} {...link(`/bots/${E(b.id)}`)}><Head look={look(`bot:${b.id}`)} mood={b.state === 'on' ? 'look' : 'off'} size={84} late={late(b.id)} /><span>{b.name}</span></a>)}</nav>{!wide && <div className="list places">{places.map(([I, l, h, to, bad]) => <a key={to} className="row" {...link(to)}><I size={27} strokeWidth={1.7} /><span className="mid"><b>{l}</b><span className="sm muted" data-bad={bad || undefined}>{h}</span></span><ChevronRight size={20} className="muted" /></a>)}</div>}<TheMac /></Screen>;
}

/** The head of whoever this chat is with, in the state that chat is in. */
function Mine({ id, size, live = true }: { id: string; size: number; live?: boolean }) { const look = useCast(); const turn = useApp((s) => s.turns[id]?.state ?? s.topics?.find((t) => t.id === id)?.turn ?? 'idle'); return <Head look={look(id)} mood={!live || turn === 'idle' ? 'look' : turn === 'waiting' ? 'ask' : 'busy'} size={size} late={late(id)} />; }
function Talk({ level, small, state }: { level?: () => number; small?: boolean; state: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!level || matchMedia('(prefers-reduced-motion: reduce)').matches) return; let raf = 0; let loud = 0; const f = () => { loud += (Math.min(1, level() * 1.5) - loud) * 0.3; el.current?.style.setProperty('--loud', loud.toFixed(3)); raf = requestAnimationFrame(f); }; f(); return () => { cancelAnimationFrame(raf); el.current?.style.setProperty('--loud', '0'); }; }, [level]);
  return <div className="rtalk" ref={el} data-small={small || undefined} aria-hidden="true"><Head look="hermes" mood={state === 'waiting' ? 'ask' : state !== 'idle' ? 'busy' : 'look'} size={260} /></div>;
}
register('room', ['#07070d', '#07070d'], {
  Mark: ({ id, name, small }) => { const look = useCast(); void name; return <span className={small ? 'mark s' : 'mark'}><Head look={look(id)} size={small ? 38 : 56} late={late(id)} /></span>; },
  Lead: ({ id }) => <span className="lead">{id.startsWith('group:') ? <Crowd id={id} size={54} /> : <Mine id={id} size={58} />}</span>,
  Tiny: ({ id, size, busy }) => { const look = useCast(); return <Head look={look(id)} mood={busy ? 'busy' : 'look'} size={size} late={late(id)} />; },
  Face: ({ id, name: said }) => { const t = useApp((s) => s.topics?.find((x) => x.id === id)); const bots = useBots(); const name = said ?? (t?.kind === 'bot' ? t.name : t?.lockedTo ? bots?.find((b) => b.id === t.lockedTo)?.name ?? t.name : 'Hermes'); return <span className="face"><Mine id={id} size={48} live={false} /><b>{name}</b></span>; },
  Working: ({ id }) => { const look = useCast(); return <div className="onit" style={{ '--clay': CLAY[look(id)] } as CSSProperties}><Mine id={id} size={76} /><Progress id={id} /></div>; },
  Portrait: ({ id, name, state }) => { const look = useCast(); void name; return <div className="portrait"><Head look={look(`bot:${id}`)} mood={state === 'on' ? 'look' : 'off'} size={168} /></div>; },
  Talk, Door: () => <div className="rtalk" data-door="" aria-hidden="true"><Head look="coral" size={118} late={2} /><Head look="hermes" size={156} late={5} /><Head look="nova" size={118} late={7} /></div>,
});
const Tiny = ({ look, x, y, s }: { look: Look; x: number; y: number; s: number }) => <svg x={x} y={y} width={s} height={s} viewBox="0 0 100 100"><image href={new URL(`./heads/${look}.webp`, import.meta.url).href} width="100" height="100" /><g fill="#f4f4f6"><circle cx="47.7" cy="61.7" r="5.6" /><circle cx="72.7" cy="58.3" r="5.6" /></g><g fill="#050507"><circle cx="50" cy="60" r="3" /><circle cx="75" cy="56.6" r="3" /></g></svg>;
const Preview = () => <svg className="mini" viewBox="0 0 120 150" aria-hidden="true"><rect width="120" height="150" fill="#07070d" />{([['coral', 14], ['nova', 50], ['hermes', 86]] as [Look, number][]).map(([l, y], i) => <g key={l}><Tiny look={l} x={4} y={y - 2} s={34} /><rect x="44" y={y + 5} width="24" height="4" rx="2" fill="#fff" /><rect x="72" y={y + 5} width="26" height="4" rx="2" fill="#8f8da3" />{i === 0 ? <><rect x="44" y={y + 15} width="28" height="11" rx="5.500" fill="#fff6ea" /><rect x="76" y={y + 15.500} width="24" height="10" rx="5" fill="none" stroke="#55535f" /></> : i === 1 ? <><rect x="44" y={y + 18} width="66" height="4" rx="2" fill="#34333d" /><rect x="44" y={y + 18} width="46" height="4" rx="2" fill="#a77be0" /></> : <rect x="44.500" y={y + 15} width="44" height="12" rx="4" fill="#17171f" stroke="#55535f" />}</g>)}<rect x="6" y="130" width="22" height="15" rx="5" fill="#fff6ea" /><rect x="32" y="130" width="82" height="15" rx="6" fill="#22222b" />{[45, 63, 82, 101].map((x) => <circle key={x} cx={x} cy="137.500" r="2.300" fill="#fff" />)}</svg>;
export const room: Design = { id: 'room', name: 'Common Room', line: 'Every chat has a face, and you answer right in the list', Preview, Frame: RoomFrame, Inbox: Asks, Today: Day, More: Rest };
