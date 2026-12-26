import { useState } from 'react';
import { flushSync } from 'react-dom';
import type { HookEvent, HookSource } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStay } from '../lib/place.ts';
import { go } from '../lib/router.ts';
import { attempt, toast, useApp } from '../lib/store.ts';
import { full, when } from '../lib/time.ts';
import { Bar, Empty, Screen, Seg, Sheet, Skeleton, Trouble, useLoad } from '../ui/kit.tsx';
import { Markdown } from '../ui/Markdown.tsx';
const E = encodeURIComponent;
export function EventRow({ e, here, onReply }: { e: HookEvent; here?: boolean; onReply?: (id: string) => void }) {
  const [open, setOpen] = useState(false); const c = e.severity === 'info' ? undefined : e.severity;
  return <><button className="row" onClick={() => setOpen(true)}><span className="dot" data-c={c} /><span className="mid"><b className="wrap2">{e.test ? e.title.replace(/^Test: /, '') : e.title}</b><span className="sm muted clip">{e.body.replace(/[*_`#]/g, '') || e.source}</span></span>{e.test && <span className="tag">Test</span>}<time className="xs muted">{when(e.at)}</time></button>{open && <Sheet title={e.title} onClose={() => setOpen(false)}><p className="sm muted" style={{ marginBottom: 12 }}>{e.source}, {full(e.at)}</p><Markdown text={e.body} strict /><div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>{e.topicId && !here && <button className="btn" onClick={() => { setOpen(false); go(`/t/${E(e.topicId!)}?at=${e.at}`); }}>Open topic</button>}{e.url && <a className="btn" href={e.url} target="_blank" rel="noopener noreferrer">Open link</a>}{onReply && <button className="btn" onClick={() => { flushSync(() => setOpen(false)); onReply(e.id); }}>Reply to this</button>}</div></Sheet>}</>;
}
export function Connection({ s, onTest }: { s: HookSource; onTest: () => void }) {
  const off = s.health === 'off';
  return <div className="row" style={{ alignItems: 'flex-start' }}><span className="dot" data-c={s.health === 'ok' ? 'good' : s.health === 'problem' ? 'bad' : undefined} style={{ marginTop: 7 }} /><span className="mid"><b>{s.name}</b>{off && <b className="sm">Not connected. Real alerts do not reach this app.</b>}<span className="sm muted">{s.note}</span><span className="xs muted" data-num>{s.lastAt ? `Last ${full(s.lastAt)}, ${s.count7d} this week` : 'Nothing real received yet'}</span></span><button className="btn" data-s="sm" aria-label={`${off ? 'Sample' : 'Test'}, ${s.name}`} onClick={onTest}>{off ? 'Sample' : 'Test'}</button></div>;
}
export function Events() {
  const live = useApp((s) => s.events.length); const [tab, setTab] = useStay<'feed' | 'src'>('alerts', 'feed'); const { data, error, reload } = useLoad(() => api<HookEvent[]>('/api/events?limit=100'), [live], 'events'); const { data: src, error: srcErr, reload: again } = useLoad(() => api<HookSource[]>('/api/hooks'), [live], 'hooks'); const [q, setQ] = useStay('alerts from', '');
  const kinds = [...new Set((data ?? []).map((e) => e.source))];
  return <Screen lay="rows" bar={<Bar title="Alerts" parent="/more" />}><Seg label="View" value={tab} set={setTab} options={[['feed', 'What came in'], ['src', 'Connections']]} /><div style={{ height: 16 }} />
    {tab === 'feed' ? error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton /> : !data.length ? <Empty title="No alerts yet">Anything your own scripts send to this app lands here.</Empty> : <><div className="chips" style={{ marginBottom: 14 }}><button className="chip" aria-pressed={!q} onClick={() => setQ('')}>All</button>{kinds.map((k) => <button key={k} className="chip" aria-pressed={q === k} onClick={() => setQ(k)}>{src?.find((s) => s.id === k)?.name ?? k}</button>)}</div><div className="list">{data.filter((e) => !q || e.source === q).map((e) => <EventRow key={e.id} e={e} />)}</div></>
      : srcErr && !src ? <Trouble error={srcErr} retry={again} /> : !src ? <Skeleton /> : <>{src.some((x) => x.health === 'off') && <p className="sm muted" style={{ marginBottom: 12 }}>{src.filter((x) => x.health !== 'off').length} of {src.length} are connected. The rest still need a way in.</p>}<div className="list">{[...src].sort((a, b) => Number(a.health === 'off') - Number(b.health === 'off')).map((x) => <Connection key={x.id} s={x} onTest={async () => { const r = await attempt(api<{ note: string }>(`/api/hooks/${E(x.id)}/test`, { method: 'POST' })); if (r) toast(r.note); reload(); again(); }} />)}</div></>}</Screen>;
}
