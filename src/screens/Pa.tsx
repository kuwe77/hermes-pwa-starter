import { useContext, useEffect, useState } from 'react';
import { CalendarDays, ChevronRight, CodeXml, Globe, ListChecks, Mail, MessagesSquare, Settings2, type LucideIcon } from 'lucide-react';
import { readSites, WATCH, type PaPage, type PaSetup, type Watch } from '../../shared/pa.ts';
import { looks, type Timing } from '../../shared/timing.ts';
import { api } from '../lib/api.ts';
import { inOpen } from '../lib/place.ts';
import { go, link, useCardParam } from '../lib/router.ts';
import { askOpen, attempt, useApp } from '../lib/store.ts';
import { clock, full, when } from '../lib/time.ts';
import { CardView } from '../ui/CardView.tsx';
import { TimingField } from '../ui/Timing.tsx';
import { Bar, Confirm, Empty, Screen, Sheet, Skeleton, Switch, Trouble, Under, useLoad } from '../ui/kit.tsx';
import { topicTo } from './Home.tsx';

const ICON: Record<Watch, LucideIcon> = { email: Mail, calendar: CalendarDays, tasks: ListChecks, chats: MessagesSquare, code: CodeXml, web: Globe };
const named = (ids: Watch[]) => WATCH.filter((w) => ids.includes(w.id)).map((w) => w.name).join(', ');

/** The PA on one page: what it suggests, what it looks at, and how earlier ones ended. */
export function Pa() {
  const want = useCardParam(); const under = useContext(Under); const cards = useApp((s) => s.open); const tick = useApp((s) => s.cronTick); const synced = useApp((s) => s.synced); const all = (cards ?? []).filter((c) => c.source === 'pa');
  const { data, error, reload, setData } = useLoad(() => api<PaPage>('/api/pa'), [tick, synced, all.length], 'pa'); const [edit, setEdit] = useState(false); const [busy, setBusy] = useState(false); const topicId = data?.topicId;
  // Its row in the list of chats counts what is new here, so reading this page clears it.
  useEffect(() => { if (topicId && !under) void api(`/api/topics/${encodeURIComponent(topicId)}/read`, { method: 'POST' }).catch(() => {}); }, [topicId, all.length, under]);
  const shown = !!data?.on && !!all.length;
  useEffect(() => { if (want && shown && !under) inOpen(`card-${want}`)?.scrollIntoView({ block: 'center' }); }, [want, shown, under]);
  // What waits did not come along at the start: ask once more, and say so when that fails too.
  const [lost, setLost] = useState<string | null>(null); const none = !!data?.on && !cards; const fetchOpen = () => { setLost(null); askOpen().catch((e) => setLost(e.message)); };
  useEffect(() => { if (!none) return; const t = setTimeout(fetchOpen, 4000); return () => clearTimeout(t); }, [none]);
  // The choices as they are now, also when another device or Hermes changed them.
  const change = () => { reload(); setEdit(true); };
  // A look that was started from here is followed until it ends.
  useEffect(() => { if (!data?.looking) return; const t = setInterval(reload, 5000); return () => clearInterval(t); }, [data?.looking]);
  const look = async () => { setBusy(true); const ok = await attempt(api('/api/pa/look', { method: 'POST' }), 'Looking now. This can take a few minutes.'); setBusy(false); if (ok) setTimeout(reload, 2500); };
  const connect = async (id: Watch) => { setBusy(true); const r = await attempt(api<{ topicId: string }>('/api/pa/connect', { json: { id } })); setBusy(false); if (r) go(topicTo(r.topicId)); };
  const forget = async (id: string) => { const d = await attempt(api<PaPage>('/api/pa/forget', { json: { id } }), 'It may come up again'); if (d) setData(d); };
  const again = async () => { setBusy(true); const d = await attempt(api<PaPage>('/api/pa', { json: { ...data!.setup, sites: data!.setup.sites.join(' ') } }), 'Your PA is on again'); setBusy(false); if (d) setData(d); };
  const sub = !data ? ' ' : !data.on ? 'Off' : data.looking ? 'Looking now' : [data.lastAt && `Looked ${when(data.lastAt)}`, data.nextAt && `${data.lastAt ? 'next' : 'First look'} ${when(data.nextAt) === clock(data.nextAt) ? clock(data.nextAt) : full(data.nextAt)}`].filter(Boolean).join(', ') || 'On';
  return <Screen bar={<Bar title="PA" sub={sub} parent="/">{data?.on && <button className="ib" aria-label="What it looks at, and when" onClick={change}><Settings2 size={23} /></button>}</Bar>}>
    {error && !data ? <Trouble error={error} retry={reload} /> : lost && none ? <Trouble error={lost} retry={fetchOpen} /> : !data || none ? <Skeleton rows={3} h={150} /> : !data.on ? <><p className="pa-lead">Your personal assistant. A few times a day Hermes looks through what you choose, and suggests what is worth doing. You approve or reject each one. Nothing is sent, booked or changed before you say yes.</p><Setup start={data.setup} schedule={data.schedule} on={false} done={setData} />{data.past.length > 0 && <Past data={data} forget={forget} />}</> : <>
      {data.trouble && <div className="pa-trouble" role="status"><p>{data.trouble.text}</p>{data.trouble.again && <button className="btn" data-s="sm" disabled={busy} onClick={() => void again()}>Turn on again</button>}</div>}
      {all.length ? <div className="cards">{[...all].sort((a, b) => b.createdAt - a.createdAt).map((c) => <CardView key={c.id} card={c} />)}</div> : <Empty title={data.looking ? 'Looking now' : data.lastAt ? 'Nothing to suggest' : 'The first look is still to come'} action={!data.looking && !data.trouble ? <button className="btn" disabled={busy} onClick={() => void look()}>Look now</button> : undefined}>{data.looking ? 'What is worth your time shows up here.' : data.nextAt ? `It looks ${data.lastAt ? 'again ' : ''}${when(data.nextAt) === clock(data.nextAt) ? `at ${clock(data.nextAt)}` : full(data.nextAt)}.` : ''}</Empty>}
      <section className="sect"><h2>What it looks at, and when</h2><div className="list">
        <button className="row" onClick={change}><span className="mid"><b>{named(data.setup.watch)}</b><span className="sm muted">{data.schedule}</span></span><ChevronRight size={18} className="muted" /></button>
        {data.blind.map((b) => { const I = ICON[b.id]; return <div key={b.id} className="row"><I size={22} color="var(--ask-ink)" /><span className="mid"><b>Could not see: {named([b.id])}</b>{b.why && <span className="sm muted">{b.why}</span>}</span><button className="btn" data-s="sm" disabled={busy} onClick={() => void connect(b.id)}>Connect</button></div>; })}
        {data.topicId && <a className="row" {...link(topicTo(data.topicId))}><span className="mid"><b>PA chat</b><span className="sm muted">What you approved, and what Hermes said</span></span><ChevronRight size={18} className="muted" /></a>}
      </div>{all.length > 0 && !data.looking && !data.trouble && <button className="btn" data-v="quiet" disabled={busy} style={{ marginTop: 8 }} onClick={() => void look()}>Look now</button>}</section>
      {data.past.length > 0 && <Past data={data} forget={forget} />}</>}
    {edit && data && <Sheet title="What it looks at, and when" onClose={() => setEdit(false)}><Setup key={JSON.stringify(data.setup)} start={data.setup} schedule={data.schedule} on done={(d) => { setData(d); setEdit(false); }} /></Sheet>}
  </Screen>;
}

function Past({ data, forget }: { data: PaPage; forget: (id: string) => void }) {
  return <details className="sect pa-past"><summary>Earlier</summary><div className="list">{data.past.map((p) => <div key={p.id} className="row"><span className="mid"><b className="wrap2">{p.title}</b><span className="sm muted" data-end={p.end === 'done' || p.end === 'doing' ? 'yes' : p.end === 'no' || p.end === 'never' ? 'no' : undefined} style={p.end === 'failed' || p.end === 'unsure' ? { color: 'var(--bad-ink)' } : undefined}>{p.says}, {when(p.at)}</span></span>{p.end === 'never' && <button className="btn" data-s="sm" onClick={() => forget(p.id)}>Allow again</button>}</div>)}</div></details>;
}

/** Turning it on and changing it are the same few questions. */
const USUAL: Timing = { every: 240, from: 8, to: 20, days: [0, 1, 2, 3, 4, 5, 6] };
function Setup({ start, schedule, on, done }: { start: PaSetup; schedule: string; on: boolean; done: (d: PaPage) => void }) {
  const [watch, setWatch] = useState(start.watch); const [sites, setSites] = useState(start.sites.join('\n')); const [more, setMore] = useState(start.more); const [timing, setTiming] = useState(start.timing); const [busy, setBusy] = useState(false); const [off, setOff] = useState(false);
  const web = watch.includes('web'); const { sites: hosts, bad } = readSites(sites); const no = !watch.length ? 'Choose at least one.' : web && bad.length ? `“${bad[0]}” is not a website address.` : web && !hosts.length ? 'Write at least one website address.' : '';
  const save = async () => { setBusy(true); const d = await attempt(api<PaPage>('/api/pa', { json: { watch, sites, more, timing } }), on ? 'Saved' : 'Your PA is on'); setBusy(false); if (d) done(d); };
  return <form className="pa-form" onSubmit={(e) => { e.preventDefault(); if (!busy && !no) void save(); }}>
    <fieldset><legend>{on ? 'Look at' : 'What should it look at?'}</legend><div className="list">{WATCH.map((w) => { const I = ICON[w.id]; const is = watch.includes(w.id); return <div key={w.id} className="row"><I size={22} color="var(--accent-ink)" /><span className="mid"><b>{w.name}</b><span className="sm muted">{w.says}</span></span><Switch label={w.name} on={is} set={(x) => setWatch(WATCH.map((y) => y.id).filter((id) => (id === w.id ? x : watch.includes(id))))} /></div>; })}</div></fieldset>
    {web && <label className="f">Which websites?<textarea className="field" rows={2} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={3000} value={sites} onChange={(e) => setSites(e.target.value)} placeholder="myshop.com" /><span className="sm muted" style={{ fontWeight: 400 }}>It opens these and no others.</span></label>}
    <label className="f">Anything else it should know?<textarea className="field" rows={3} maxLength={600} value={more} onChange={(e) => setMore(e.target.value)} placeholder="Clients matter most. Leave out newsletters." /></label>
    {timing ? <><TimingField value={timing} set={setTiming}>Each one uses your AI plan, like a long message does.{looks(timing).length > 12 ? ' This many can use up a small plan.' : ''} However often it looks, you get at most 6 new suggestions a day.</TimingField>{on && !start.timing && <button type="button" className="btn" data-v="quiet" onClick={() => setTiming(null)}>Keep it as it is now</button>}</>
      : <div className="f"><span>When should it look?</span><p>{schedule}</p><button type="button" className="btn" onClick={() => setTiming(USUAL)}>Choose another time</button></div>}
    <button className="btn" data-v="primary" disabled={busy || !!no}>{busy ? 'One moment' : on ? 'Save' : 'Turn on'}</button>{no && <p className="sm muted" role="status">{no}</p>}
    {on && <button type="button" className="btn" data-v="danger" disabled={busy} onClick={() => setOff(true)}>Turn off</button>}
    {off && <Confirm danger yes="Turn off" text="Your PA stops looking, and takes back what you have not answered. Its chat is put away, not deleted." onClose={() => setOff(false)} onYes={async () => { setBusy(true); const d = await attempt(api<PaPage>('/api/pa/off', { method: 'POST' }), 'Your PA is off'); setBusy(false); if (d) done(d); }} />}
  </form>;
}
