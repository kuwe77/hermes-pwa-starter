import './academy.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Plus } from 'lucide-react';
import type { Card, Topic } from '../../../shared/types.ts';
import { inCat, listed, openCat, useCats } from '../../lib/chats.ts';
import { register } from '../../lib/design.ts';
import { returned } from '../../lib/place.ts';
import { go, link, useCardParam, useWide } from '../../lib/router.ts';
import { useApp } from '../../lib/store.ts';
import { clock, took, when } from '../../lib/time.ts';
import { EventRow } from '../../screens/Events.tsx';
import { asks, CallKey, FirstChat, HomeKeys, PutAway, rowTo, Signs, topicTo, useAsks, useSays } from '../../screens/Home.tsx';
import { TheMac, usePlaces, type Place } from '../../screens/More.tsx';
import { useToday } from '../../screens/Today.tsx';
import { Gallery } from '../../ui/Album.tsx';
import { CardView } from '../../ui/CardView.tsx';
import { CatFoot, CatKeys, MoreKey } from '../../ui/ChatMenu.tsx';
import { DayLine } from '../../ui/DayLine.tsx';
import { Bar, Screen, Skeleton, Trouble } from '../../ui/kit.tsx';
import { LimitsKey } from '../../ui/Limits.tsx';
import { Crowd } from '../../ui/Mark.tsx';
import { Stack } from '../../ui/Stack.tsx';
import { UpdateBar } from '../../ui/UpdateBar.tsx';
import type { Design } from '../index.tsx';
import { isOn, many, PLACES, useNews, type Frame } from '../nav.ts';
import { Head, type Look, type Mood } from '../room/Head.tsx';
import { Answer, Chip, late, sideOf, useBots, useCast, useKeep, words, type Filed } from '../room/index.tsx';

const E = encodeURIComponent; const DAY = 864e5; const SHOWN = 8;

/** Whoever a chat is with: the same head as in Common Room, or everyone who is in a group. */
function Face({ id, size, mood }: { id: string; size: number; mood?: Mood }) {
  const look = useCast(); const off = useApp((s) => !!s.topics?.find((t) => t.id === id)?.bot?.paused);
  return id.startsWith('group:') ? <Crowd id={id} size={size} /> : <Head look={look(id)} size={size} mood={off ? 'off' : mood} late={late(id)} />;
}
/** The same, in the state that chat is in. */
function Mine({ id, size, live = true }: { id: string; size: number; live?: boolean }) { const turn = useApp((s) => s.turns[id]?.state ?? s.topics?.find((t) => t.id === id)?.turn ?? 'idle'); return <Face id={id} size={size} mood={!live || turn === 'idle' ? 'look' : turn === 'waiting' ? 'ask' : 'busy'} />; }
/** One piece for each step of Hermes' own list. Without a list nobody knows how much is left, so the line only shows that it is moving. */
function Steps({ id }: { id: string }) {
  const plan = useApp((s) => s.topics?.find((t) => t.id === id)?.plan); if (!plan) return <span className="stepline" data-open="" role="progressbar" aria-label="Working"><i /></span>;
  const done = Math.min(plan.total, plan.done); const bits = Math.min(plan.total, 12);
  return <span className="stepline" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={plan.total} aria-valuenow={done}>{Array.from({ length: bits }, (_, i) => <i key={i} data-done={(i + 1) / bits <= done / plan.total || undefined} />)}<span data-num>{done} of {plan.total}</span></span>;
}
function Stat() { const n = useApp((s) => s.topics?.filter((t) => t.turn === 'working').length ?? 0); return <span className="stat" data-busy={n > 0 || undefined}><i />{n ? `On ${n} ${n === 1 ? 'job' : 'jobs'}` : 'Free right now'}</span>; }
const Brand = ({ size }: { size: number }) => <a className="brand" aria-label="Hermes, to the chats" {...link('/')}><Head look="hermes" size={size} late={3} /><span><b>Hermes</b><Stat /></span></a>;

/** Everything that waits on them as black cards. Closed, the first one is whole and the others only show that they are there. */
function Waiting({ all, topics }: { all: Card[]; topics: Topic[] | null }) {
  const [open, setOpen] = useState(false); const some = all.slice(0, SHOWN); const wide = open && some.length > 1; const left = all.length - some.length;
  const list = wide ? some : some.slice(0, 1); const name = (c: Card) => topics?.find((t) => t.id === c.topicId)?.name ?? 'Hermes';
  return <section className="deck" aria-label="Waiting on you" data-more={wide ? undefined : Math.min(2, some.length - 1)}>{list.map((c, i) => <article key={c.id} className="black"><Face id={c.topicId ?? 'dm'} size={48} mood={c.state === 'working' ? 'busy' : 'ask'} /><div className="mid"><p className="by"><span className="clip">{name(c)}</span><time>{when(c.createdAt)}</time></p><h2><a {...link(`/inbox?card=${E(c.id)}`)}>{words(c)}</a></h2></div>
    <div className="acts1"><Answer c={c} />{i === 0 && some.length > 1 && <button className="fan" aria-expanded={wide} aria-label={wide ? 'Show one' : `Show all ${some.length}`} onClick={() => setOpen(!wide)}><span data-num>{all.length} waiting</span>{wide ? <ChevronsDownUp size={16} /> : <ChevronsUpDown size={16} />}</button>}</div></article>)}{wide && left > 0 && <a className="btn" data-v="quiet" data-s="sm" {...link('/inbox')}>{left} more</a>}</section>;
}
function Row({ t, here, held, open }: { t: Topic; here: boolean; /** What the assistant has found, which waits on a page of its own. */ held: Card[]; open: (f: Filed) => void }) {
  const says = useSays(t); const busy = t.turn === 'working'; const c = held[0]; const file = t.file && Date.now() - t.file.at < 2 * DAY ? t.file : null; const mood: Mood = t.turn === 'waiting' || c ? 'ask' : busy ? 'busy' : t.last?.role === 'assistant' && Date.now() - t.last.at < DAY ? 'glad' : 'look';
  return <article className="line" data-chat={t.id} data-here={here || undefined} data-new={t.unread > 0 || undefined}><Face id={t.id} size={50} mood={mood} /><div className="mid"><p className="top"><a data-stop="" aria-current={here ? 'page' : undefined} {...link(rowTo(t))}><b className="clip">{t.name}</b></a>{(t.lockedTo || t.notesOnly || t.muted || t.pinned) && <span className="signs"><Signs t={t} /></span>}{!busy && t.last && <time>{when(t.last.at)}</time>}</p><p className="under1"><span className="clip">{c ? words(c) : says}</span>{t.unread > 0 && <span className="unread" aria-label={`${t.unread} new`}>{many(t.unread)}</span>}</p>
    {busy ? <Steps id={t.id} /> : c ? <span className="do1"><Answer c={c} more={held.length - 1} at="/pa" /></span> : t.turn === 'waiting' ? <span className="do1"><a className="btn" data-v="primary" data-s="sm" {...link(topicTo(t.id))}>Answer</a></span> : file && <span className="do1"><Chip f={file} open={open} /></span>}</div><MoreKey t={t} /></article>;
}
/** The chats, with what waits on them on top. */
function Home({ topic = null, path = '/', desk }: { topic?: string | null; path?: string; /** Under the bar of a big screen, which has the mark and the keys. */ desk?: boolean }) {
  const topics = useApp((s) => s.topics); const { all } = useAsks(); const pa = useApp((s) => s.open)?.filter((c) => c.source === 'pa') ?? []; const { cats, now } = useCats(); const [file, setFile] = useState<Filed | null>(null); const box = useRef<HTMLDivElement>(null); const top = () => box.current?.scrollTo({ top: 0, behavior: 'smooth' });
  const rank = (t: Topic) => (t.pinned ? 4 : 0) + (t.turn === 'waiting' ? 2 : t.turn !== 'idle' ? 1 : 0); const rows = inCat(listed(topics) ?? [], now).sort((a, b) => rank(b) - rank(a) || (b.last?.at ?? 0) - (a.last?.at ?? 0));
  return <section className="screen ahome">{desk ? <div /> : <header className="bar"><Brand size={48} /><div className="keys"><HomeKeys call={false} /></div><CallKey /></header>}
    <div className="scroll" ref={box}><div className="stackup">{all.length > 0 && <Waiting all={all} topics={topics} />}
      <div className="tabs1">{cats.length > 0 ? <div className="seg" role="group" aria-label="Show"><button aria-pressed={!now} onClick={() => { openCat(''); top(); }}>All</button><CatKeys onPick={top} /></div> : <h2>Chats</h2>}<LimitsKey /></div>
      {!topics ? <Skeleton rows={6} h={64} /> : rows.length ? <nav className="lines" aria-label="Topics" data-walk="">{rows.map((t) => <Row key={t.id} t={t} held={t.kind === 'pa' ? pa : []} open={setFile} here={t.id === topic || (t.kind === 'pa' && path === '/pa')} />)}</nav> : !now && <FirstChat />}
      {topics && <CatFoot n={rows.length} />}{topics && !now && <PutAway n={rows.length} />}</div></div><UpdateBar />{file && <Gallery key={file.id} file={file} topicId={topics?.find((t) => t.file?.id === file.id)?.id} onClose={() => setFile(null)} />}</section>;
}
const First = () => <Home />;
function AcademyFrame({ path, topic, wide, banner, bare, waiting }: Frame) {
  useKeep(); const fresh = useNews(); const was = useRef(true); const now = sideOf(path, topic); const side = now === null ? was.current : now === 'chats'; was.current = side;
  const tab = ([to, l, I]: (typeof PLACES)[number]) => <a key={to} aria-current={isOn(to, path, topic) ? 'page' : undefined} {...link(to)}><I size={wide ? 18 : 22} strokeWidth={1.9} /><span>{l}</span>{to === '/inbox' && waiting > 0 && <span className="count">{many(waiting)}</span>}{to === '/more' && fresh && <span className="count new"><span className="vh">Update ready</span></span>}</a>;
  // The page sits at the same spot in both layouts, so turning the phone never throws away what is open on it.
  return <div className="app acad" data-note={banner ? true : undefined} data-bare={bare || undefined} data-col={(wide && side) || undefined}>{wide && banner}
    {wide && <header className="topbar"><Brand size={46} /><nav aria-label="Main">{PLACES.map(tab)}</nav><div className="keys"><HomeKeys call={false} /></div><CallKey /></header>}{wide && side && <aside className="aside"><Home topic={topic} path={path} desk /></aside>}
    <main>{!wide && banner}<Stack wide={wide} rest={<Today />} list={First} /></main>{!wide && <nav data-dock="" className="adock" aria-label="Main">{PLACES.map(tab)}</nav>}</div>;
}

/** Everything waiting on them: one is open to answer, the rest wait beside it or under it. */
function NeedsYou() {
  const wide = useWide(); const { all: now, ready } = useAsks(); const want = useCardParam(); const every = useApp((s) => s.open); const topics = useApp((s) => s.topics); const extra = every?.find((c) => c.id === want); const all = extra && !now.includes(extra) ? [extra, ...now] : now;
  const order = [...all].sort((a, b) => Number(asks(b)) - Number(asks(a)) || a.createdAt - b.createdAt);
  // The open one stays until it is answered or they pick another; a new question joins the line.
  const at = useRef<{ want: string | null; id?: string }>({ want: null }); if (at.current.want !== want && (!want || order.some((c) => c.id === want))) at.current = { want, id: want ?? at.current.id };
  const first = order.find((c) => c.id === at.current.id) ?? order[0]; at.current.id = first?.id; const rest = order.filter((c) => c !== first);
  const top = useRef<HTMLDivElement>(null); const up = () => top.current?.closest('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' }); useEffect(() => { if (want && !returned()) up(); }, [want]);
  const [, again] = useState(0); const pick = (c: Card) => { at.current = { want: c.id, id: c.id }; go(`/inbox?card=${E(c.id)}`, true); again((n) => n + 1); up(); };
  const who = (c: Card) => topics?.find((t) => t.id === c.topicId); const state = (c: Card) => (c.state === 'working' ? 'On it' : c.state === 'failed' ? 'Did not work' : c.state === 'unknown' ? 'Not confirmed' : asks(c) ? 'Stopped until you answer' : 'No rush');
  const bar = <Bar title="Needs you" sub={ready ? (order.length ? `${order.length} ${order.length === 1 ? 'question' : 'questions'} waiting` : 'Nothing is waiting') : ' '} />;
  const line = (some: Card[]) => <nav className="lines" aria-label="Waiting on you" data-walk="">{some.map((c) => <a key={c.id} className="line" data-stop="" aria-current={c === first ? 'true' : undefined} data-here={c === first || undefined} href={`/inbox?card=${E(c.id)}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); pick(c); }}><Face id={c.topicId ?? 'dm'} size={44} mood={c.state === 'working' ? 'busy' : 'ask'} /><span className="mid"><span className="top"><span className="from clip">{who(c)?.name ?? 'Hermes'}</span><time>{when(c.createdAt)}</time></span><b className="wrap2">{words(c)}</b></span></a>)}</nav>;
  const open = first && <div className="opened" ref={top}><article className="sheet1"><header className="black"><Face id={first.topicId ?? 'dm'} size={52} mood={first.state === 'working' ? 'busy' : 'ask'} /><p className="mid"><b className="clip">{who(first)?.name ?? 'Hermes'}</b><span>{state(first)}, {when(first.createdAt)}</span></p>{who(first) && <a className="btn" data-s="sm" {...link(topicTo(first.topicId!))}>Open chat</a>}</header><CardView key={first.id} card={first} /></article></div>;
  if (wide && first) return <div className="duo1"><section className="screen">{bar}<div className="scroll"><div className="stackup">{line(order)}</div></div></section><section className="screen"><div /><div className="scroll"><div className="pad"><div className="col">{open}</div></div></div></section></div>;
  return <Screen bar={bar}>{!ready ? <Skeleton rows={3} h={120} /> : first ? <>{open}{rest.length > 0 && <section className="sect"><h2>Next</h2>{line(rest)}</section>}</> : <div className="calm"><Head look="hermes" size={132} mood="glad" /><p>Questions stay here until you answer them.</p></div>}</Screen>;
}

const Plate = ({ title, children }: { title: string; children: ReactNode }) => <section className="plate"><h2>{title}</h2>{children}</section>;
/** One whole day: what ran while they did other things, what runs now, and what is next. */
function Today() {
  const { data, error, reload, line, now } = useToday(); const r = data?.runs;
  return <Screen lay="day" bar={<Bar title={data?.greeting ?? 'Today'} sub={line} />}>{error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton rows={4} h={130} /> : <div className="day1">
    <section className="black sum"><h2>{r?.ok ? <><b data-num>{r.ok}</b> {r.ok === 1 ? 'job' : 'jobs'} done for you</> : 'Quiet so far'}</h2><p data-num>{r && r.total > 0 ? <>{r.silent} had nothing to report. {r.failed ? <em>{r.failed} failed.</em> : 'None failed.'}</> : 'Nothing has run yet today.'}</p>{data.day.length > 0 && <DayLine runs={data.day} start={data.dayStart} />}</section>
    <div>{data.working.length > 0 && <Plate title="On now">{data.working.map((w) => <a key={w.topicId} className="item" {...link(topicTo(w.topicId))}><Face id={w.topicId} size={44} mood="busy" /><span className="mid"><span className="top"><b className="clip">{w.name}</b><time data-num>{took(now - w.since)}</time></span><Steps id={w.topicId} /></span></a>)}</Plate>}
      {data.next.length > 0 && <Plate title="Up next">{data.next.map((x) => <a key={x.cronId + x.at} className="item" {...link(`/crons/${E(x.cronId)}`)}><time className="at1">{clock(x.at)}</time><span className="mid"><b className="wrap2">{x.name}</b>{when(x.at) !== clock(x.at) && <span className="sm muted">{when(x.at)}</span>}</span></a>)}</Plate>}</div>
    <div>{data.failed.length > 0 && <Plate title="Failed">{data.failed.slice(0, 8).map((x) => <a key={x.id} className="item" {...link(`/crons/${E(x.cronId)}`)}><span className="mid"><span className="top"><b className="clip">{x.cronName}</b><time>{clock(x.startedAt)}</time></span><span className="sm bad1 wrap2">{x.preview || 'Failed'}</span></span></a>)}</Plate>}
      {data.events.length > 0 && <Plate title="Updates">{data.events.slice(0, 5).map((e) => <EventRow key={e.id} e={e} />)}</Plate>}</div></div>}</Screen>;
}
/** The whole crew, then every other page, then the computer they all work on. */
function Kit() {
  const bots = useBots(); const places = usePlaces().filter((p) => p[3] !== '/bots'); const half = Math.ceil(places.length / 2); const list = (all: Place[]) => <nav className="plate">{all.map(([I, l, h, to, bad]) => <a key={to} className="item" {...link(to)}><i className="sign1"><I size={20} strokeWidth={1.8} /></i><span className="mid"><b>{l}</b><span className="sm" data-bad={bad || undefined}>{h}</span></span><ChevronRight size={18} /></a>)}</nav>;
  return <Screen lay="rows" bar={<Bar title="More" />}><div className="more1">{bots ? <nav className="plate crew1" aria-label="Bots">{bots.map((b) => <a key={b.id} {...link(`/bots/${E(b.id)}`)}><Face id={b.isMain ? 'dm' : `bot:${b.id}`} size={64} mood={b.state === 'on' ? 'look' : 'off'} /><span className="clip">{b.name}</span>{b.state !== 'on' && <span className="vh">, paused</span>}</a>)}<a {...link('/bots')}><i className="sign1"><Plus size={22} strokeWidth={1.8} /></i><span>All bots</span></a></nav> : <Skeleton rows={1} h={180} />}<div className="halves">{list(places.slice(0, half))}{list(places.slice(half))}</div><TheMac /></div></Screen>;
}

function Talk({ level, small, state }: { level?: () => number; small?: boolean; state: string }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!level || matchMedia('(prefers-reduced-motion: reduce)').matches) return; let raf = 0; let loud = 0; const f = () => { loud += (Math.min(1, level() * 1.5) - loud) * 0.3; el.current?.style.setProperty('--loud', loud.toFixed(3)); raf = requestAnimationFrame(f); }; f(); return () => { cancelAnimationFrame(raf); el.current?.style.setProperty('--loud', '0'); }; }, [level]);
  return <div className="atalk" ref={el} data-small={small || undefined} aria-hidden="true"><Head look="hermes" mood={state === 'waiting' ? 'ask' : state !== 'idle' ? 'busy' : 'glad'} size={250} /></div>;
}
const useWho = (id: string, said?: string) => { const t = useApp((s) => s.topics?.find((x) => x.id === id)); const bots = useBots(); return said ?? (t?.kind === 'bot' ? t.name : t?.lockedTo ? bots?.find((b) => b.id === t.lockedTo)?.name ?? t.name : 'Hermes'); };
register('academy', ['#f1f3f0', '#0c0f0d'], {
  Mark: ({ id, small }) => <span className={small ? 'mark s' : 'mark'}><Face id={id} size={small ? 38 : 50} /></span>,
  Tiny: ({ id, size, busy }) => <Face id={id} size={size} mood={busy ? 'busy' : 'look'} />,
  Lead: ({ id }) => <span className="lead"><Mine id={id} size={46} /></span>,
  Face: ({ id, name }) => <span className="face"><Mine id={id} size={34} live={false} /><b>{useWho(id, name)}</b></span>,
  Working: ({ id }) => <div className="onit1"><Mine id={id} size={44} /><Steps id={id} /></div>,
  Portrait: ({ id, state }) => <div className="portrait black"><Face id={`bot:${id}`} mood={state === 'on' ? 'glad' : 'off'} size={150} /></div>,
  Talk, Door: () => <div className="atalk" data-door="" aria-hidden="true"><Head look="hermes" mood="glad" size={170} /></div>,
});
const Tiny = ({ look, x, y, s }: { look: Look; x: number; y: number; s: number }) => <svg x={x} y={y} width={s} height={s} viewBox="0 0 100 100"><image href={new URL(`../room/heads/${look}.webp`, import.meta.url).href} width="100" height="100" /><g fill="#f4f4f6"><circle cx="47.7" cy="61.7" r="5.6" /><circle cx="72.7" cy="58.3" r="5.6" /></g><g fill="#050507"><circle cx="50" cy="60" r="3" /><circle cx="75" cy="56.6" r="3" /></g></svg>;
const Preview = () => <svg className="mini" viewBox="0 0 120 150" aria-hidden="true"><rect width="120" height="150" fill="#f1f3f0" /><Tiny look="hermes" x={6} y={6} s={17} /><rect x="27" y="12" width="26" height="4.5" rx="2" fill="#111512" /><rect x="97" y="8" width="15" height="13" rx="4" fill="#111512" /><circle cx="104.5" cy="14.5" r="2" fill="#c9ff63" />
  <rect x="13" y="52" width="94" height="13" rx="6" fill="#4a524c" /><rect x="8" y="26" width="104" height="35" rx="7" fill="#111512" /><Tiny look="cash" x={12} y={30} s={16} /><rect x="32" y="33" width="52" height="4" rx="2" fill="#f6f8f4" /><rect x="32" y="46" width="20" height="9" rx="3" fill="#c9ff63" /><rect x="55" y="46" width="16" height="9" rx="3" fill="#39413b" />
  <rect x="8" y="73" width="104" height="80" rx="7" fill="#fff" />{([['coral', 77, 30, 58], ['nova', 97, 38, 50]] as [Look, number, number, number][]).map(([l, y, a, b]) => <g key={l}><Tiny look={l} x={12} y={y} s={16} /><rect x="32" y={y + 4} width={a} height="3.2" rx="1.6" fill="#111512" /><rect x="32" y={y + 10} width={b} height="2.4" rx="1.2" fill="#a9b0a9" /></g>)}
  <rect x="7" y="126" width="106" height="17" rx="7" fill="#171c19" /><rect x="9.5" y="128.5" width="19" height="12" rx="4.5" fill="#353d37" />{[19, 40, 60, 80, 100].map((x) => <circle key={x} cx={x} cy="134.5" r="2" fill={x < 20 ? '#c9ff63' : '#aab2ab'} />)}</svg>;
export const academy: Design = { id: 'academy', name: 'Academy', line: 'White plates, and black cards for what waits on you', Preview, Frame: AcademyFrame, Inbox: NeedsYou, Today, More: Kit };
