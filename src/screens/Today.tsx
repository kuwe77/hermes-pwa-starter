import type { CronRun, HookEvent } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { go, link } from '../lib/router.ts';
import { useApp } from '../lib/store.ts';
import { clock, took, when } from '../lib/time.ts';
import { Skeleton, Trouble, useLoad, useNow } from '../ui/kit.tsx';
import { EventRow } from './Events.tsx';
import { holds } from './Home.tsx';
import { DayLine, type DayRun } from '../ui/DayLine.tsx';
export interface Day { day: DayRun[]; dayStart: number; greeting: string; runs: { ok: number; failed: number; silent: number; total: number }; failed: CronRun[]; next: { cronId: string; name: string; at: number }[]; events: HookEvent[]; working: { topicId: string; name: string; since: number }[] }
/** Everything a Today page shows, however it is laid out. */
export function useToday() {
  const tick = useApp((s) => s.cronTick); const n = useApp((s) => s.open?.filter(holds).length ?? 0); const news = useApp((s) => s.events[0]?.id); const synced = useApp((s) => s.synced); const { data, error, reload } = useLoad(() => api<Day>('/api/today'), [tick, n, news, synced], 'today'); const now = useNow(1000, !!data?.working.length);
  const line = !data ? ' ' : [n ? `${n} ${n === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you', data.working.length ? `Hermes is busy in ${data.working.length} ${data.working.length === 1 ? 'topic' : 'topics'}` : ''].filter(Boolean).join('. ') + '.';
  return { data, error, reload, n, line, now };
}
export function Today() {
  const { data, error, reload, n, line, now } = useToday(); const r = data?.runs;
  const soon = data?.next.length ? <section className="sect"><h2>Coming up</h2><div className="list">{data.next.map((x) => <a key={x.cronId + x.at} className="row" {...link(`/crons/${encodeURIComponent(x.cronId)}`)}><b className="mid"><span className="wrap2">{x.name}</span></b><time className="sm muted">{when(x.at) === clock(x.at) ? clock(x.at) : `${when(x.at)}, ${clock(x.at)}`}</time></a>)}</div></section> : null;
  return <section className="screen"><header className="hello"><h1>{data?.greeting ?? 'Today'}</h1><p>{line}</p></header><div className="scroll"><div className="pad today-pad"><div className="col today">{error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton /> : <>
    {n > 0 && <button className="btn full" data-v="ask" onClick={() => go('/inbox')}>Answer {n === 1 ? 'it' : `all ${n}`}</button>}
    {data.working.length > 0 && <section className="sect"><h2>Hermes is working on</h2><div className="list">{data.working.map((w) => <a key={w.topicId} className="row" {...link(`/t/${encodeURIComponent(w.topicId)}`)}><b className="mid">{w.name}</b><span className="muted" data-num>{took(now - w.since)}</span></a>)}</div></section>}
    <section className="sect" data-w="full"><h2>Today's jobs</h2>{r && (r.total > 0 || data.day.length > 0) ? <DayLine runs={data.day} start={data.dayStart} beside={soon}><p className="sm muted" style={{ marginTop: 12 }} data-num>{r.ok} sent something, {r.failed ? <b style={{ color: 'var(--bad-ink)' }}>{r.failed} failed</b> : 'none failed'}, {r.silent} had nothing to report.</p></DayLine> : <><p className="muted">Nothing has run yet today.</p>{soon}</>}
      {data.failed.length > 0 && <div className="list" style={{ marginTop: 14 }}>{data.failed.slice(0, 5).map((f) => <a key={f.id} className="row" {...link(`/crons/${encodeURIComponent(f.cronId)}`)}><span className="dot" data-c="bad" /><span className="mid"><b className="clip">{f.cronName}</b><span className="sm muted clip">{f.preview || 'Failed'}</span></span><time className="xs muted">{clock(f.startedAt)}</time></a>)}</div>}</section>
    {data.events.length > 0 && <section className="sect"><h2>Latest updates</h2><div className="list">{data.events.slice(0, 5).map((e) => <EventRow key={e.id} e={e} />)}</div></section>}
  </>}</div></div></div></section>;
}
