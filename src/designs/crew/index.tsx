import '@fontsource-variable/gabarito/wght.css';
import './crew.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronRight, Files as FilesIcon, Hand, Menu, Phone, Sun, Users, type LucideIcon } from 'lucide-react';
import type { Bot, Card, Cron, Topic } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { register } from '../../lib/design.ts';
import { returned } from '../../lib/place.ts';
import { go, link, useCardParam, usePath, useWide } from '../../lib/router.ts';
import { useApp } from '../../lib/store.ts';
import { clock, took, when } from '../../lib/time.ts';
import { asks, FirstChat, front, HomeKeys, isHere, NewChat, PutAway, rowTo, Signs, topicTo, useAsks, useSays } from '../../screens/Home.tsx';
import { doing, inCat, listed, useCats } from '../../lib/chats.ts';
import { CatFoot, Cats, MoreKey } from '../../ui/ChatMenu.tsx';
import { LimitsKey } from '../../ui/Limits.tsx';
import { UpdateBar } from '../../ui/UpdateBar.tsx';
import { Stack } from '../../ui/Stack.tsx';
import { EventRow } from '../../screens/Events.tsx';
import { TheMac, usePlaces } from '../../screens/More.tsx';
import { useToday } from '../../screens/Today.tsx';
import { CardView } from '../../ui/CardView.tsx';
import { Crowd, symbol } from '../../ui/Mark.tsx';
import { Bar, Empty, Screen, Skeleton, Trouble, useLoad, useNow } from '../../ui/kit.tsx';
import type { Design } from '../index.tsx';
import { isOn, many, useNews, type Frame } from '../nav.ts';
import { Toy, type Mood } from './Toy.tsx';

const MAIN = 'default'; const E = encodeURIComponent;
const useBots = () => useLoad(() => api<Bot[]>('/api/bots'), [useApp((s) => s.botTick), useApp((s) => s.synced)], 'bots');
/** Who answers in a topic: the bot it is locked to, or Hermes. */
const whoIn = (t?: Topic) => t?.bot?.id ?? t?.lockedTo ?? MAIN;
const chatOf = (id: string) => (id === MAIN ? 'dm' : `bot:${id}`);
/** A bot is doing whatever its topics say it is doing. */
function useMood(id: string, state = 'on'): { mood: Mood; topic?: Topic; beat: number } {
  const topics = useApp((s) => s.topics); const held = useApp((s) => id === MAIN && !!s.open?.some((c) => c.state === 'open' && asks(c)));
  const among = useApp((s) => s.topics?.filter((t) => t.group && s.turns[t.id]?.group?.who.some((w) => w.id === chatOf(id))).map((t) => t.id).join(' ') ?? ''); const mine = topics?.filter((t) => (t.group ? among.split(' ').includes(t.id) : whoIn(t) === id)) ?? []; const topic = mine.find((t) => t.turn === 'waiting') ?? mine.find((t) => t.turn === 'working') ?? mine.find((t) => t.turn === 'queued'); const beat = useApp((s) => (topic ? s.pulses[topic.id] ?? 0 : 0));
  return { mood: held || topic?.turn === 'waiting' ? 'waiting' : topic ? 'working' : state === 'on' ? 'idle' : 'off', topic, beat };
}
const WORD: Record<Mood, string> = { idle: 'Ready', working: 'Working', waiting: 'Needs you', off: 'Off' };
const LiveToy = ({ id, name, state, size, bust }: { id: string; name: string; state?: string; size: number; bust?: boolean }) => { const m = useMood(id, state); return <Toy id={id} name={name} mood={m.mood} beat={m.beat} size={size} bust={bust} />; };
/** The toy of whoever answers in this topic, in the state that topic is in. */
function TopicToy({ id, size, bust }: { id: string; size: number; bust?: boolean }) { const t = useApp((s) => s.topics?.find((x) => x.id === id)); const turn = useApp((s) => t?.turn ?? s.turns[id]?.state ?? 'idle'); const beat = useApp((s) => s.pulses[id] ?? 0); const who = whoIn(t); if (t?.group) return <Crowd id={id} size={size} />; return <Toy id={who} name={who === MAIN ? 'Hermes' : t?.bot ? t.name : who} mood={t?.bot?.paused ? 'off' : turn === 'waiting' ? 'waiting' : turn === 'idle' ? 'idle' : 'working'} beat={beat} size={size} bust={bust} />; }

/** Hermes at the front of the shelf, saying the one thing that matters most right now. */
function Stage({ size }: { size: number }) {
  const { live, all, ready } = useAsks(); const topics = useApp((s) => s.topics); const dm = front(topics); const { mood, beat } = useMood(MAIN); const busy = topics?.filter((t) => t.turn === 'working') ?? []; const n = all.length; const name = (c: Card) => topics?.find((t) => t.id === c.topicId)?.name;
  const [text, act, to]: [ReactNode, string, string] = live ? [<><b className="wrap2">{live.title}</b>{name(live) && <span className="sm">I am stuck on this in {name(live)}.</span>}</>, 'Answer', `/inbox?card=${E(live.id)}`]
    : dm?.unread ? [<b>I left you {dm.unread === 1 ? 'a message' : `${dm.unread} messages`}.</b>, 'Read it', topicTo(dm.id)]
    : n ? [<><b>{n === 1 ? 'One thing needs you.' : `${n} things need you.`}</b><span className="sm wrap2">{all[0].title}</span></>, 'See them', '/inbox']
    : busy.length ? [<><b>Busy in {busy.slice(0, 2).map((t) => t.name).join(' and ')}.</b><span className="sm">Nothing needs you.</span></>, 'Watch', topicTo(busy[0].id)] : [<><b>{ready ? 'All quiet here.' : 'One moment.'}</b>{ready && <span className="sm">Nothing needs you.</span>}</>, 'Call me', dm ? `/call/${E(dm.id)}` : ''];
  return <div className="podium"><a className="boss" aria-label={`Hermes, ${WORD[mood]}`} {...link('/bots/default')}><Toy id={MAIN} name="Hermes" mood={mood} beat={beat} size={size} /></a><div className="speech"><div>{text}</div>{to && <a className="btn" data-v={n || dm?.unread ? 'ask' : 'primary'} data-s="sm" {...link(to)}>{act}</a>}</div></div>;
}
function Shelf() {
  const team = listed(useApp((s) => s.topics))?.filter((t) => t.kind === 'bot') ?? [];
  return <nav className="shelf" aria-label="Bots">{team.map((t) => <Mate key={t.id} t={t} />)}</nav>;
}
/** One tap and they are talking to that bot. */
function Mate({ t }: { t: Topic }) { const id = t.bot?.id ?? t.id.slice(4); const { mood, beat } = useMood(id, t.bot?.paused ? 'paused' : 'on'); return <a className="mate" data-chat={t.id} data-mood={mood} aria-label={`${t.name}, ${WORD[mood]}${t.unread ? `, ${t.unread} new` : ''}`} {...link(topicTo(t.id))}><Toy id={id} name={t.name} mood={mood} beat={beat} size={58} />{t.unread > 0 && <span className="unread" aria-hidden="true">{many(t.unread)}</span>}<span className="clip">{t.name}</span></a>; }
function TellHermes() {
  const to = useApp((s) => front(s.topics)?.id); const [make, setMake] = useState(false); const inside = <><span>Tell Hermes what to do</span><i><ArrowUp size={20} strokeWidth={2.4} /></i></>;
  return to ? <a className="tell" {...link(topicTo(to))}>{inside}</a> : <><button className="tell" onClick={() => setMake(true)}>{inside}</button>{make && <NewChat onClose={() => setMake(false)} />}</>;
}

/** One topic as a tile. Its colour is its state: green is working, yellow is waiting on them. */
function Room({ t }: { t: Topic }) {
  const says = useSays(t); const I = t.group ? Users : symbol(t.name); const who = t.lockedTo;
  return <div className="held" data-chat={t.id}><a className="room" data-turn={t.turn === 'queued' ? 'working' : t.turn} data-unread={t.unread > 0 || undefined} {...link(rowTo(t))}><span className="top"><I size={24} strokeWidth={1.9} aria-hidden="true" /><span className="signs"><Signs t={t} /></span>{t.unread > 0 && <span className="unread" aria-label={`${t.unread} new`}>{many(t.unread)}</span>}</span><b className="wrap2">{t.name}</b><span className="last">{says}</span>{(t.turn !== 'idle' || who || t.group) && <span className="in"><TopicToy id={t.id} size={46} bust /></span>}{t.turn === 'idle' && t.last && <time>{when(t.last.at)}</time>}</a><MoreKey t={t} /></div>;
}
function Floor() {
  // The bots stand on the shelf already. In a category they stand among its rooms.
  const all = useApp((s) => s.topics); const { now } = useCats(); const topics = all && inCat(listed(all)!, now).filter((t) => now || (t.kind !== 'dm' && t.kind !== 'bot'));
  return <div className="floor"><h2>Rooms</h2>{all && <Cats />}{!topics ? <Skeleton rows={4} h={120} /> : topics.length ? <nav className="rooms" aria-label="Topics">{[...topics].sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(b.turn !== 'idle') - Number(a.turn !== 'idle')).map((t) => <Room key={t.id} t={t} />)}</nav> : !now && <FirstChat />}{topics && <CatFoot n={topics.length} />}{topics && !now && <PutAway n={topics.length} />}</div>;
}

const NAV: [string, string, LucideIcon][] = [['/', 'Crew', Users], ['/inbox', 'Needs you', Hand], ['/today', 'Today', Sun], ['/more', 'More', Menu]];
const First = () => <section className="screen chome"><header className="bar" data-root=""><h1>Hermes</h1><LimitsKey /><HomeKeys call={false} /></header><div className="scroll"><Stage size={118} /><Shelf /><div className="sheetlet"><TellHermes /><Floor /></div></div><UpdateBar /></section>;
function Benched({ id, children }: { id: string; children: ReactNode }) { const wide = useWide(); return <div className="withbench">{children}{wide && <Bench key={id} id={id} />}</div>; }
const dress = (page: ReactNode, url: string) => { const id = /^\/t\/([^/?]+)/.exec(url)?.[1]; return id ? <Benched id={decodeURIComponent(id)}>{page}</Benched> : page; };
function CrewFrame({ path, topic, wide, banner, bare, waiting, page }: Frame) {
  const fresh = useNews();
  const tab = (to: string, l: string, I: LucideIcon) => <a key={to} aria-current={isOn(to, path, topic) || (to === '/more' && !wide && path.startsWith('/files')) ? 'page' : undefined} {...link(to)}><I size={wide ? 22 : 25} strokeWidth={1.9} />{l}{to === '/inbox' && waiting > 0 && <span className="count">{many(waiting)}</span>}{to === '/more' && fresh && <span className="count new"><span className="vh">Update ready</span></span>}</a>;
  // The page sits at the same spot in both layouts, so turning the phone never throws away what is open on it.
  return <div className="app crew" data-note={banner ? true : undefined} data-bare={bare || undefined}>{wide && banner}
    {wide && <aside className="cside"><div><header className="bar" data-root=""><h1>Hermes</h1><HomeKeys /></header><LimitsKey /></div><div className="scroll"><Stage size={92} /><nav className="cnav" aria-label="Main">{[...NAV.slice(0, 3), ['/files', 'Files', FilesIcon] as (typeof NAV)[0], NAV[3]].map((x) => tab(...x))}</nav><Shelf />{(topic || page) && <RoomList topic={topic} />}</div><UpdateBar /></aside>}
    <main>{!wide && banner}<Stack wide={wide} dress={dress} rest={<section className="screen"><div /><div className="scroll"><div className="pad"><TellHermes /><Floor /></div></div></section>} list={First} /></main>
    {!wide && <nav data-dock="" className="cdock" aria-label="Main">{NAV.slice(0, 2).map((x) => tab(...x))}<button className="ring" aria-label="Call Hermes" onClick={() => go('/call/dm')}><Phone size={26} /></button>{NAV.slice(2).map((x) => tab(...x))}</nav>}</div>;
}
const RoomList = ({ topic }: { topic: string | null }) => { const path = usePath(); const { cats, now } = useCats(); const topics = inCat(listed(useApp((s) => s.topics)) ?? [], now).filter((t) => now || t.kind !== 'bot'); return <nav className="roomlist" aria-label="Topics">{cats.length > 0 && <Cats />}{topics.map((t) => { const I = t.group ? Users : symbol(t.name, t.kind === 'bot'); return <a key={t.id} data-chat={t.id} aria-current={t.id === topic || isHere(t, path) ? 'page' : undefined} data-turn={t.turn} {...link(rowTo(t))}><I size={19} aria-hidden="true" /><span className="clip">{t.name}</span>{t.unread > 0 && <span className="count" aria-label={`${t.unread} new`}>{many(t.unread)}</span>}</a>; })}</nav>; };
/** On a wide screen the bot stands beside its chat, with what it does here on a schedule. */
function Bench({ id }: { id: string }) {
  const t = useApp((s) => s.topics?.find((x) => x.id === id)); const turn = useApp((s) => s.turns[id]?.state ?? 'idle'); const since = useApp((s) => s.turns[id]?.startedAt); const step = useApp((s) => doing(s.turns[id]?.group) ?? s.turns[id]?.steps.at(-1)?.label); const now = useNow(1000, turn !== 'idle'); const { data: bots } = useBots(); const { data: crons } = useLoad(() => api<Cron[]>('/api/crons'), [useApp((s) => s.cronTick)], 'crons'); const who = whoIn(t); const b = t?.group ? undefined : bots?.find((x) => (who === MAIN ? x.isMain : x.id === who)); const jobs = crons?.filter((c) => c.enabled && c.topicId === id).sort((a, z) => (a.nextAt ?? 9e15) - (z.nextAt ?? 9e15)).slice(0, 6) ?? [];
  return <aside className="bench"><div className="stand"><TopicToy id={id} size={150} /></div><div className="tale"><h2>{b?.name ?? t?.name ?? 'Hermes'}</h2><p>{turn === 'waiting' ? t?.group ? 'Waiting for you' : 'Has its hand up for you' : turn === 'idle' ? 'Ready' : `${step ?? 'Thinking'}${since ? `, ${took(now - since)}` : ''}`}</p>{b && <a className="btn" data-s="sm" {...link(`/bots/${E(b.id)}`)}>About {b.name}</a>}</div>{jobs.length > 0 && <section><h3>Jobs in this room</h3>{jobs.map((c) => <a key={c.id} className="row" {...link(`/crons/${E(c.id)}`)}><b className="mid"><span className="wrap2">{c.name}</span></b><time className="sm muted">{c.nextAt ? (when(c.nextAt) === clock(c.nextAt) ? clock(c.nextAt) : `${when(c.nextAt)}, ${clock(c.nextAt)}`) : ''}</time></a>)}</section>}</aside>;
}

/** A line of raised hands: the first one is answered here, the rest queue behind it. */
function Queue() {
  const { all: now, ready } = useAsks(); const want = useCardParam(); const every = useApp((s) => s.open); const topics = useApp((s) => s.topics); const extra = every?.find((c) => c.id === want); const all = extra && !now.includes(extra) ? [extra, ...now] : now;
  const order = [...all].sort((a, b) => Number(asks(b)) - Number(asks(a)) || a.createdAt - b.createdAt); 
  // Whoever is at the front stays there until answered or until they tap another; a new question joins the line.
  const front = useRef<{ want: string | null; due: string | null; id?: string }>({ want: null, due: null }); const f = front.current; if (f.want !== want) { f.want = want; f.due = want; } if (f.due && order.some((c) => c.id === f.due)) { f.id = f.due; f.due = null; }
  const first = order.find((c) => c.id === f.id) ?? order[0]; f.id = first?.id; const rest = order.filter((c) => c !== first); const from = (c: Card) => topics?.find((t) => t.id === c.topicId);
  const top = useRef<HTMLDivElement>(null); useEffect(() => { if (want && !returned()) top.current?.closest('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); }, [want]);
  return <Screen bar={<Bar title="Needs you" sub={ready ? (order.length ? `${order.length} ${order.length === 1 ? 'hand' : 'hands'} up` : 'No hands up') : ' '} />}>{!ready ? <Skeleton rows={3} h={150} /> : <>
    {first ? <div className="front" ref={top}><div className="asker"><Toy id={whoIn(from(first))} name="Hermes" mood={first.state === 'working' ? 'working' : first.state === 'open' ? 'waiting' : 'idle'} size={84} /><p><b>{from(first)?.name ?? 'Hermes'}</b><span className="sm muted">{first.state === 'working' ? 'On it' : asks(first) && first.state === 'open' ? 'Stopped until you answer' : 'When you have a minute'}</span></p></div><CardView key={first.id} card={first} /></div> : <Empty title="No hands up" action={<Toy id={MAIN} name="Hermes" size={120} />}>Questions stay here until you answer.</Empty>}
    {rest.length > 0 && <section className="sect"><h2>Next in line</h2><div className="line">{rest.map((c) => <a key={c.id} className="ticket" href={`/inbox?card=${E(c.id)}`} onClick={(e) => { e.preventDefault(); go(`/inbox?card=${E(c.id)}`, true); }}><Toy id={whoIn(from(c))} name="Hermes" mood="waiting" size={44} bust /><span className="mid"><b className="wrap2">{c.title}</b><span className="sm muted clip">{[from(c)?.name, when(c.createdAt)].filter(Boolean).join(', ')}</span></span><ChevronRight size={18} /></a>)}</div></section>}
    </>}</Screen>;
}

/** The day as a shift: who is on now, what is next on the clock, and what got done. */
function Shift() {
  const { data, error, reload, n, line, now } = useToday(); const topics = useApp((s) => s.topics); const r = data?.runs; const done = data ? [...data.day].filter((x) => x.kind === 'ok').reverse() : [];
  return <Screen bar={<Bar title={data?.greeting ?? 'Today'} sub={line} />}>{error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton rows={4} h={110} /> : <div className="shift">
    <section className="on"><h2>On now</h2><div className="floorline">{data.working.length ? data.working.map((w) => <a key={w.topicId} className="job" {...link(topicTo(w.topicId))}><TopicToy id={w.topicId} size={92} /><b className="wrap2">{w.name ?? topics?.find((t) => t.id === w.topicId)?.name}</b><span className="sm" data-num>{took(now - w.since)}</span></a>) : <div className="job"><LiveToy id={MAIN} name="Hermes" size={92} /><b>Nobody is working</b><span className="sm">{n ? 'Some are waiting for you' : 'The crew is ready'}</span></div>}{n > 0 && <a className="btn" data-v="ask" {...link('/inbox')}>Answer {n === 1 ? 'it' : `all ${n}`}</a>}</div></section>
    {data.failed.length > 0 && <section><h2>Failed</h2><div className="list">{data.failed.slice(0, 8).map((x) => <a key={x.id} className="row" {...link(`/crons/${E(x.cronId)}`)}><time className="sm muted at" data-num>{clock(x.startedAt)}</time><span className="mid"><b className="wrap2">{x.cronName}</b><span className="sm wrap2" style={{ color: 'var(--bad-ink)' }}>{x.preview || 'Failed'}</span></span></a>)}</div></section>}
    {data.next.length > 0 && <section data-wide=""><h2>Up next</h2><div className="clockrow">{data.next.map((x) => <a key={x.cronId + x.at} className="slot" {...link(`/crons/${E(x.cronId)}`)}><time data-num>{clock(x.at)}</time><b className="wrap2">{x.name}</b>{when(x.at) !== clock(x.at) && <span className="sm muted">{when(x.at)}</span>}</a>)}</div></section>}
    <section><h2>Done today</h2>{r && r.total > 0 ? <><p className="muted" data-num>{r.ok} sent something, {r.failed ? <b style={{ color: 'var(--bad-ink)' }}>{r.failed} failed</b> : 'none failed'}, {r.silent} had nothing to report.</p>{done.length > 0 && <div className="list" style={{ marginTop: 12 }}>{done.slice(0, 12).map((x) => <a key={x.id} className="row" {...link(`/crons/${E(x.cronId)}`)}><time className="sm muted at" data-num>{clock(x.at)}</time><b className="mid"><span className="wrap2">{x.name}</span></b></a>)}</div>}</> : <p className="muted">Nothing has run yet today.</p>}</section>
    {data.events.length > 0 && <section><h2>Latest updates</h2><div className="list">{data.events.slice(0, 5).map((e) => <EventRow key={e.id} e={e} />)}</div></section>}</div>}</Screen>;
}
function Toolbox() {
  const places = usePlaces();
  return <Screen bar={<Bar title="More" />}><div className="tools">{[[FilesIcon, 'Files', 'Photos, papers and links', '/files'] as (typeof places)[0], ...places].map(([I, l, h, to, bad]) => <a key={to} className="tool" data-bad={bad || undefined} {...link(to)}><I size={30} strokeWidth={1.7} /><b>{l}</b><span className="sm">{h}</span></a>)}</div><TheMac /></Screen>;
}

/** On a call Hermes fills the wall and moves with the sound. */
function Talk({ level, small, beat = 0, state }: { level?: () => number; small?: boolean; beat?: number; state: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!level || matchMedia('(prefers-reduced-motion: reduce)').matches) return; let raf = 0; let loud = 0; const f = () => { loud += (Math.min(1, level() * 1.5) - loud) * 0.3; el.current?.style.setProperty('--loud', loud.toFixed(3)); raf = requestAnimationFrame(f); }; f(); return () => { cancelAnimationFrame(raf); el.current?.style.setProperty('--loud', '0'); }; }, [level]);
  return <div className="ctalk" ref={el} data-small={small || undefined} aria-hidden="true"><Toy id={MAIN} name="Hermes" mood={state === 'waiting' ? 'waiting' : state !== 'idle' ? 'working' : 'idle'} beat={beat} size={230} /></div>;
}
register('crew', ['#17613f', '#0b2a1b'], {
  Mark: ({ id, name, small }) => { const bot = id.startsWith('bot:') ? id.slice(4) : id === 'dm' ? MAIN : ''; const I = symbol(name); return <span className={small ? 'mark s' : 'mark'} aria-hidden="true">{bot ? <Toy id={bot} name={name} size={small ? 32 : 44} bust /> : <I size={small ? 22 : 26} strokeWidth={1.8} />}</span>; },
  Tiny: ({ id, name, size, busy }) => <Toy id={id === 'dm' ? MAIN : id.slice(4)} name={name} mood={busy ? 'working' : 'idle'} size={size} bust />,
  Lead: ({ id }) => <span className="lead"><TopicToy id={id} size={46} bust /></span>,
  Face: ({ id, name }) => { const who = whoIn(useApp((s) => s.topics?.find((t) => t.id === id))); const by = name ? (id === 'dm' ? MAIN : id.slice(4)) : who; return <span className="face" aria-hidden={!name}><Toy id={by} name={name ?? by} size={42} bust />{name && <b>{name}</b>}</span>; },
  Working: ({ id }) => <TopicToy id={id} size={76} />,
  Portrait: ({ id, name, state }) => <div className="portrait"><LiveToy id={id} name={name} state={state} size={150} /></div>,
  Talk, Door: () => <div className="ctalk" data-door="" aria-hidden="true"><Toy id={MAIN} name="Hermes" size={150} /></div>,
});
const Preview = () => <svg className="mini" viewBox="0 0 120 150" aria-hidden="true"><rect width="120" height="150" fill="oklch(0.44 0.095 158)" /><g transform="translate(8 8)"><Toy id={MAIN} name="Hermes" size={44} /></g><rect x="56" y="16" width="56" height="30" rx="7" fill="oklch(0.985 0.008 100)" /><rect x="62" y="23" width="38" height="3.6" rx="1.8" fill="oklch(0.24 0.03 160)" /><rect x="62" y="33" width="24" height="8" rx="3" fill="oklch(0.84 0.155 86)" /><path d="M0 70a9 9 0 0 1 9-9h102a9 9 0 0 1 9 9v80H0z" fill="oklch(0.955 0.012 140)" />{[[9, 70], [63, 70], [9, 101], [63, 101]].map(([x, y], i) => <g key={i}><rect x={x} y={y} width="48" height="26" rx="5" fill={i === 1 ? 'oklch(0.44 0.095 158)' : i === 2 ? 'oklch(0.84 0.155 86)' : '#fff'} /><rect x={x + 6} y={y + 8} width="26" height="3.4" rx="1.7" fill={i === 1 ? '#fff' : 'oklch(0.24 0.03 160)'} /><rect x={x + 6} y={y + 15} width="34" height="2.4" rx="1.2" fill={i === 1 ? '#fff' : 'oklch(0.24 0.03 160)'} opacity="0.4" /></g>)}<rect y="133" width="120" height="17" fill="#fff" /><circle cx="60" cy="134" r="9" fill="oklch(0.84 0.155 86)" /></svg>;
export const crew: Design = { id: 'crew', name: 'Crew', line: 'Wind-up bots that show you what they are doing', Preview, Frame: CrewFrame, Inbox: Queue, Today: Shift, More: Toolbox };
