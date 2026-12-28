import { useEffect, useRef, useState } from 'react';
import type { News } from '../../shared/update.ts';
import { api } from '../lib/api.ts';
import { go } from '../lib/router.ts';
import { attempt, useApp } from '../lib/store.ts';
import { when } from '../lib/time.ts';
import { act, progress, reload, useUpdate } from '../lib/update.ts';
import { Bar, Empty, Screen, Skeleton, Switch, Trouble } from '../ui/kit.tsx';
import { topicTo } from './Home.tsx';

function Points({ news, only }: { news: News[]; /** No version above the points when there is one version. */ only?: boolean }) { return <div className="md">{news.map((n) => <section key={n.version}>{!(only && news.length === 1) && <h3>{n.version}</h3>}<ul>{n.items.map((x) => <li key={x}>{x}</li>)}</ul></section>)}</div>; }

/** The version that runs, the one that is ready, and the button between them. */
export function Update() {
  const live = useApp((s) => s.link); const auto = useApp((s) => s.me?.settings.updates ?? true); const { data, error, busy: pressed, away } = useUpdate(true); const [asking, setAsking] = useState(false); const busy = pressed || asking; const run = data?.run; const on = run?.state === 'running';
  const askHermes = async () => { setAsking(true); const r = await attempt(api<{ topicId: string }>('/api/update/ask', { method: 'POST' })); setAsking(false); if (r) go(topicTo(r.topicId)); else void reload(); };
  const next = data?.next; const failed = run?.state === 'failed' ? run : null; const done = run?.state === 'done' ? run : null;
  const p = run?.state === 'running' ? progress(run.step, away, live === 'offline') : null; const now = p?.says ?? '';
  // The button they pressed is gone by then, so the place on the page goes to what came instead.
  const head = useRef<HTMLHeadingElement>(null); useEffect(() => { if (on) head.current?.focus(); }, [on]);
  return <Screen bar={<Bar title="Update" sub={data && !on ? `You have ${data.version}` : ' '} parent="/more" />}>
    <div className="vh" role="status">{run?.state === 'running' ? `Updating to ${run.to}. ${now}` : failed?.text ?? ''}</div>
    {!data ? error ? <Trouble error={error} retry={() => void reload()} /> : <Skeleton rows={2} h={120} /> : on ? <div className="up-run">
      <h2 ref={head} tabIndex={-1}>Updating to {run.to}</h2><span className="up-bar" role="progressbar" aria-label="Update" aria-valuemin={0} aria-valuemax={3} aria-valuenow={p!.at}><i style={{ width: `${p!.at * 30}%` }} /></span>
      <p>{now}</p><p className="sm muted">It takes a few minutes. You can use the app meanwhile, or put your phone away. Hermes keeps running.</p></div> : <>
      {failed && <div className="pa-trouble"><p>{failed.text}</p>{!data.no && <button className="btn" data-s="sm" disabled={busy} onClick={() => void askHermes()}>Ask Hermes to look</button>}</div>}
      {next ? <section className="up-next"><h2>Version {next.version} is ready</h2>{next.news.length > 0 && <Points news={next.news} only />}
        {data.no ? <><p>{data.no.text}</p>{data.no.ask && <button className="btn" data-v="primary" disabled={busy} onClick={() => void askHermes()}>Ask Hermes to update it</button>}</>
          : <><button className="btn" data-v="primary" disabled={busy} onClick={() => void act('/api/update', { version: next.version })}>{busy ? 'One moment' : failed ? 'Try again' : 'Update now'}</button><p className="sm muted">It is tried out beside this one first. If it does not run on your computer, {data.version} stays. Your chats and settings are kept.</p></>}</section>
        : <>{done?.note && <div className="pa-trouble"><p>{done.note}</p></div>}<Empty title={done ? `Updated to ${done.to}` : data.trouble ? 'Could not look' : 'You have the newest version'} action={<button className="btn" disabled={busy} onClick={() => void act('/api/update/look')}>{busy ? 'Looking' : 'Look now'}</button>}>{data.trouble ?? (data.checkedAt ? `Looked ${when(data.checkedAt)}.` : 'It has not looked yet.')}</Empty>
          {done && done.news.length > 0 && <section className="sect"><h2>What is new</h2><Points news={done.news} only /></section>}</>}
      <section className="sect"><div className="list"><div className="row"><span className="mid"><b>Look for new versions</b><span className="sm muted">Once a day, where this app was downloaded from. Nothing is put in before you say so.</span></span><Switch label="Look for new versions" on={auto} set={(x) => void attempt(api('/api/settings', { method: 'PATCH', json: { updates: x } }))} /></div></div></section></>}
  </Screen>;
}
