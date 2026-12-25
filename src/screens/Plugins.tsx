import { useEffect, useRef, useState } from 'react';
import { AppWindow, Bot, Brain, ChevronRight, Cpu, ExternalLink, Globe, MessagesSquare, Mic, Plug, Plus, Store, Wrench, type LucideIcon } from 'lucide-react';
import type { MarketItem, MarketPlugin, Plugin, PluginJob } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { go, link, useParam } from '../lib/router.ts';
import { attempt, toast } from '../lib/store.ts';
import { Markdown } from '../ui/Markdown.tsx';
import { Bar, Confirm, Empty, Screen, Seg, Sheet, Skeleton, Switch, Trouble, useLoad } from '../ui/kit.tsx';

const E = encodeURIComponent;
const KINDS: [string, string, LucideIcon][] = [['', 'All', Plug], ['tools', 'Tools', Wrench], ['automation', 'Automation', Bot], ['models', 'Models', Cpu], ['memory', 'Memory', Brain], ['web', 'Web', Globe], ['platform', 'Chat apps', MessagesSquare], ['voice', 'Voice', Mic], ['desktop', 'Desktop app', AppWindow], ['general', 'Other', Plug]];
const icon = (k: string) => KINDS.find((x) => x[0] === k)?.[2] ?? Plug;
const TIER = { official: ['Official', 'Made by the Hermes team.'], verified: ['Verified', "From the company that makes it, confirmed by the Hermes team."], community: ['', 'Made by someone outside Hermes. The Hermes team reviewed this exact version.'] } as const;
export interface Mine { mine: Plugin[]; builtin: Plugin[]; jobs: PluginJob[] }
export const loadPlugins = () => api<Mine>('/api/plugins');
/** One line for the row in Settings. */
export const tally = (d: Mine | null) => { if (!d) return ' '; const on = d.mine.filter((p) => p.on).length; const up = d.mine.filter((p) => p.update).length; return `${on} on${up ? `, ${up} ${up === 1 ? 'has' : 'have'} an update` : ''}`; };

const DOING = { add: 'Adding', update: 'Updating', on: 'Turning on' } as const;
const ended = (j: PluginJob) => (j.state === 'ask' ? `${j.title} is asking for permission` : j.state === 'unsure' ? `Not sure about ${j.title}` : j.state === 'failed' ? `${j.title} was not ${j.what === 'add' ? 'added' : j.what === 'update' ? 'updated' : 'turned on'}` : `${j.title} is ${j.what === 'add' ? 'added' : j.what === 'update' ? 'up to date' : 'on'}`);
/** Notes they have read, so a slow answer from the computer does not bring one back. */
const cleared = new Set<number>();
const LATER = 'Another plugin is being changed. Try again when it is done.';

export function Plugins({ shop }: { shop: boolean }) {
  const { data, error, setData, reload } = useLoad(loadPlugins, [], 'plugins'); const [jobs, put] = useState<PluginJob[]>([]); const [ask, setAsk] = useState(0); const [tick, setTick] = useState(0); const notes = useRef<HTMLDivElement>(null);
  const setJobs = (l: PluginJob[]) => put(l.filter((j) => !cleared.has(j.id))); const look = () => api<PluginJob[]>('/api/plugins/jobs').then(setJobs, () => {});
  useEffect(() => { void look(); }, []);
  const busy = jobs.find((j) => j.state === 'busy') ?? null; const was = useRef<PluginJob | null>(null); const asked = jobs.find((j) => j.id === ask && j.state === 'ask') ?? null;
  // The computer does the work; this only looks in on it, so a lost connection or leaving the page loses nothing.
  useEffect(() => { if (!busy) return; const t = setInterval(() => void look(), 2000); return () => clearInterval(t); }, [busy?.id]);
  /** The notes sit at the top. Far down a long list they are out of sight, so it is said where they are. */
  const tell = (text: string, bad = false) => { if ((notes.current?.getBoundingClientRect().bottom ?? 0) < 90) toast(text, bad); };
  useEffect(() => {
    const b = was.current; was.current = busy; if (busy && busy.id !== b?.id) tell(`${DOING[busy.what]} ${busy.title}. This can take a few minutes.`); if (!b || busy?.id === b.id) return;
    const j = jobs.find((x) => x.id === b.id); if (!j) toast(`${b.title} is no longer being worked on. Check its version and whether it is on.`); else if (j.state === 'ask') setAsk(j.id); else tell(`${ended(j)}. ${j.text}`.trim(), j.state !== 'done' || j.warn); reload(); setTick((n) => n + 1);
  }, [jobs]);
  const start = async (p: Promise<PluginJob>) => { const j = await attempt(p); if (j) put((l) => [...l.filter((x) => x.name !== j.name), j]); };
  const drop = (j: PluginJob) => { cleared.add(j.id); put((l) => l.filter((x) => x.id !== j.id)); void api(`/api/plugins/jobs/${j.id}`, { method: 'DELETE' }).catch(() => {}); };
  const agree = (j: PluginJob) => start(api(j.what === 'add' ? `/api/plugins/market/${E(j.name)}/add` : `/api/plugins/${E(j.name)}/update`, { json: { yes: j.id } }));
  return <Screen lay="rows" bar={<Bar title="Plugins" sub={tally(data)} parent="/settings" />}>
    <Seg label="Show" value={shop ? 'shop' : 'mine'} set={(v) => go(v === 'shop' ? '/marketplace' : '/plugins', true)} options={[['mine', 'On your computer'], ['shop', 'Marketplace']]} />
    <div role="status" ref={notes}>{jobs.map((j) => (j.state === 'busy' ? <div key={j.id} className="plugjob"><b>{DOING[j.what]} {j.title}</b><span className="sm muted">This can take a few minutes. You can leave this page.</span><span className="full plugbar"><i /></span></div>
      : <div key={j.id} className="plugjob" data-c={j.state === 'done' && !j.warn ? undefined : 'warn'}><b>{ended(j)}</b>{j.text && <span className="sm muted">{j.text}</span>}<span className="plugacts">{j.state === 'ask' && <button className="btn" data-v="primary" data-s="sm" aria-label={`See what it wants: ${j.title}`} onClick={() => setAsk(j.id)}>See what it wants</button>}<button className="btn" data-s="sm" aria-label={j.state === 'ask' ? `Not now: ${j.title}` : `OK, clear the note about ${j.title}`} onClick={() => drop(j)}>{j.state === 'ask' ? 'Not now' : 'OK'}</button></span></div>))}</div>
    <div style={{ marginTop: 16 }}>{shop ? <Market tick={tick} busy={busy} onAdd={(p) => start(api(`/api/plugins/market/${E(p.name)}/add`, { json: { sha: p.sha } }))} onHave={(k) => go(`/plugins?open=${E(k)}`, true)} /> : error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton rows={8} /> : <Here data={data} old={error} busy={!!busy} setData={setData} reload={reload} start={start} />}</div>
    {asked && <Sheet title={ended(asked)} onClose={() => setAsk(0)}><p>{asked.text}</p><ul style={{ margin: '10px 0 18px', paddingLeft: 20, listStyle: 'disc', overflowWrap: 'anywhere' }}>{asked.more.map((x, i) => <li key={i}>{x}</li>)}</ul><div style={{ display: 'grid', gap: 10 }}><button className="btn" data-v="primary" disabled={!!busy} onClick={() => { setAsk(0); void agree(asked); }}>{asked.what === 'add' ? 'Allow and add' : 'Allow and update'}</button><button className="btn" onClick={() => { drop(asked); setAsk(0); }}>{asked.what === 'add' ? 'Do not add it' : 'Keep the old one'}</button></div></Sheet>}</Screen>;
}

type Act = { p: Plugin; do: 'flip' | 'update' | 'remove' };
function Here({ data, old, busy, setData, reload, start }: { data: Mine; old: string | null; busy: boolean; setData: (d: Mine) => void; reload: () => void; start: (p: Promise<PluginJob>) => Promise<void> }) {
  const wanted = useParam('open'); const [at, setAt] = useState(wanted ?? ''); const open = [...data.mine, ...data.builtin].find((p) => p.key === at) ?? null; const setOpen = (p: Plugin | null) => setAt(p?.key ?? ''); const [sure, setSure] = useState<Act | null>(null);
  useEffect(() => { if (wanted) go('/plugins', true); }, [wanted]);
  const [all, setAll] = useState(false); const [wait, setWait] = useState(''); const held = busy || !!wait;
  const pick = (a: Act) => { setOpen(null); if (held) toast(LATER, true); else setSure(a); };
  const run = async ({ p, do: what }: Act) => {
    const at = `/api/plugins/${E(p.key)}`; if (what === 'update') return start(api(`${at}/update`, { json: {} })); if (what === 'flip' && !p.on) return start(api(`${at}/on`, { json: { on: true } }));
    setWait(p.key); const r = await attempt(what === 'remove' ? api<{ text: string }>(at, { method: 'DELETE' }) : api<{ text: string }>(`${at}/on`, { json: { on: false } }));
    // The list says so at once, and is then read again from the computer.
    if (r) { setData({ ...data, mine: what === 'remove' ? data.mine.filter((x) => x.key !== p.key) : data.mine.map((x) => (x.key === p.key ? { ...x, on: false } : x)) }); toast(`${p.name} is ${what === 'remove' ? 'removed' : 'off'}. ${r.text}`.trim()); }
    setWait(''); reload();
  };
  const Rows = (l: Plugin[]) => <div className="list">{l.map((p) => <div key={p.key} className="row plug"><button className="mid" onClick={() => setOpen(p)}><b className="wrap2">{p.name}</b><span className="sm muted wrap2">{p.about.replace(/[`*]+/g, '') || 'No description'}</span></button>{p.update && <span className="tag">Update</span>}{p.fixed ? <span className="sm muted">{p.on ? 'On' : 'Off'}</span> : wait === p.key ? <span className="sm muted" role="status">Wait</span> : <Switch label={p.name} on={p.on} set={() => pick({ p, do: 'flip' })} />}</div>)}</div>;
  const shop = data.mine.filter((p) => p.from === 'market'); const own = data.mine.filter((p) => p.from === 'own');
  const says = (a: Act): [string, string] => (a.do === 'remove' ? [`Remove ${a.p.name}`, `${a.p.name} and its files are deleted from your computer. You can add it again from the marketplace, but you may have to set it up again.`] : a.do === 'update' ? [`Update ${a.p.name}`, `Hermes fetches the newest reviewed version${a.p.next ? `, ${a.p.next},` : ''} and checks it first. If it wants to do more than now, you are asked again.`] : a.p.on ? [`Turn off ${a.p.name}`, `Whatever ${a.p.name} does for Hermes stops. You can turn it back on here.`] : [`Turn on ${a.p.name}`, `${a.p.name} will start working for Hermes on your computer.`]);
  return <>{old && <div className="plugjob" role="status" style={{ margin: '0 0 18px' }}><span className="sm muted">Could not refresh this list, so it may be old.</span><span className="plugacts"><button className="btn" data-s="sm" onClick={reload}>Try again</button></span></div>}{!data.mine.length && <Empty title="No plugins added yet">Find one in the marketplace.</Empty>}
    {shop.length > 0 && <section className="sect"><h2>From the marketplace</h2>{Rows(shop)}</section>}{own.length > 0 && <section className="sect"><h2>Added on your computer</h2>{Rows(own)}</section>}
    <section className="sect"><h2>Built into Hermes</h2>{all ? Rows(data.builtin) : <button className="btn" style={{ width: '100%' }} onClick={() => setAll(true)}>Show {data.builtin.length} built-in plugins</button>}</section>
    {open && <Sheet title={open.name} onClose={() => setOpen(null)}>{open.about ? <Markdown strict text={open.about} /> : <p className="muted">It has no description.</p>}<dl className="list" style={{ margin: '16px 0' }}>{([['State', open.on ? 'On' : 'Off'], ['Version', open.version], ['Newest', open.update ? open.next || 'A newer one is out' : '']] as const).filter((x) => x[1]).map(([k, v]) => <div key={k} className="row"><dt className="muted">{k}</dt><dd className="mid" style={{ margin: 0, textAlign: 'right' }}>{v}</dd></div>)}</dl>
      {open.outside && <p className="sm muted" style={{ marginBottom: 12 }}>A newer one is out. Hermes does not review this plugin, so update it on the computer.</p>}{open.fixed ? <p className="sm muted">{open.fixed}</p> : <div style={{ display: 'grid', gap: 10 }}>{open.update && <button className="btn" data-v="primary" disabled={held} onClick={() => pick({ p: open, do: 'update' })}>Update{open.next ? ` to ${open.next}` : ''}</button>}<button className="btn" disabled={held} onClick={() => pick({ p: open, do: 'flip' })}>{open.on ? 'Turn off' : 'Turn on'}</button>{open.from === 'market' ? <button className="btn" data-v="danger" disabled={held} onClick={() => pick({ p: open, do: 'remove' })}>Remove</button> : <p className="sm muted">It did not come from the marketplace, so it can only be removed on the computer.</p>}</div>}</Sheet>}
    {sure && <Confirm danger={sure.do === 'remove' || (sure.do === 'flip' && sure.p.on)} yes={says(sure)[0]} text={says(sure)[1]} onClose={() => setSure(null)} onYes={() => void run(sure)} />}</>;
}

interface Page { items: MarketItem[]; total: number; next: number | null; all: number }
function Market({ tick, busy, onAdd, onHave }: { tick: number; busy: PluginJob | null; onAdd: (p: MarketPlugin) => void; onHave: (key: string) => void }) {
  const [q, setQ] = useState(''); const [kind, setKind] = useState(''); const [page, setPage] = useState<(Page & { of: string }) | null>(null); const [err, setErr] = useState(''); const [n, setN] = useState(0); const [open, setOpen] = useState<MarketItem | null>(null); const [sure, setSure] = useState<MarketPlugin | null>(null); const [more, setMore] = useState(false); const now = useRef('');
  const url = (from = 0) => `/api/plugins/market?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(kind ? { kind } : {}), ...(from ? { from: String(from) } : {}) })}`; now.current = url();
  useEffect(() => { const c = new AbortController(); const of = url(); const t = setTimeout(() => { api<Page>(of, { signal: c.signal }).then((r) => { if (c.signal.aborted) return; setErr(''); setPage({ ...r, of }); }, (e) => { if (e.name !== 'AbortError') setErr(e.message); }); }, q ? 250 : 0); return () => { clearTimeout(t); c.abort(); }; }, [q, kind, n]);
  // After one is added only the marks change, so they keep their place in a long list.
  useEffect(() => { if (!tick || !page) return; const of = page.of; void api<Page>(`${of}${of.endsWith('?') ? '' : '&'}n=${page.items.length}`).then((r) => { if (now.current === of) setPage((p) => (p?.of === of && p.items.length <= r.items.length ? { ...r, of } : p)); }, () => {}); }, [tick]);
  const next = async () => { const { of, next: from } = page!; setMore(true); const r = await attempt(api<Page>(url(from!))); setMore(false); if (r) setPage((p) => (p?.of === of && p.next === from ? { ...r, of, items: [...p.items, ...r.items.filter((x) => !p.items.some((y) => y.name === x.name))] } : p)); };
  return <><input className="field" type="search" placeholder={page ? `Search ${page.all.toLocaleString('en')} plugins` : 'Search plugins'} aria-label="Search the marketplace" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="chips" style={{ margin: '12px calc(var(--gut) * -1)' }}>{KINDS.map(([k, l]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
    {err ? <Trouble error={err} retry={() => setN(n + 1)} /> : !page ? <Skeleton rows={7} h={78} /> : !page.items.length ? <Empty title="Nothing matches">Try one word, like a site or an app.</Empty> : <>
      <div className="list">{page.items.map((p) => { const I = icon(p.kind); return <button key={p.name} className="row" onClick={() => setOpen(p)}><I size={22} color="var(--accent-ink)" /><span className="mid"><b className="wrap2">{p.title}</b><span className="sm muted wrap2">{p.about}</span></span>{p.have ? <span className="tag" data-c="good">Added</span> : TIER[p.tier][0] && <span className="tag">{TIER[p.tier][0]}</span>}</button>; })}</div>
      {page.next !== null && page.of === url() && <button className="btn" style={{ width: '100%', marginTop: 18 }} disabled={more} onClick={() => void next()}>{more ? 'Loading' : 'Show more'}</button>}</>}
    {open && <Detail item={open} tick={tick} busy={busy} onClose={() => setOpen(null)} onHave={onHave} onAdd={(p) => { setOpen(null); setSure(p); }} />}
    {sure && <Confirm yes={`Add ${sure.title}`} text={`${sure.title} will run on your computer with the same access Hermes has. ${TIER[sure.tier][1]} Hermes also checks it for anything harmful before it goes on.`} onClose={() => setSure(null)} onYes={() => onAdd(sure)} />}</>;
}
function Detail({ item, tick, busy, onClose, onAdd, onHave }: { item: MarketItem; tick: number; busy: PluginJob | null; onClose: () => void; onAdd: (p: MarketPlugin) => void; onHave: (key: string) => void }) {
  const { data: p, error, reload } = useLoad(() => api<MarketPlugin>(`/api/plugins/market/${E(item.name)}`), [item.name, tick]);
  return <Sheet title={item.title} onClose={onClose}>{error && !p ? <Trouble error={error} retry={reload} /> : !p ? <Skeleton rows={4} /> : <>
    {p.have ? <button className="btn" style={{ width: '100%' }} onClick={() => { onClose(); onHave(p.have!); }}>On your computer. Open it</button> : p.no ? <p className="muted">{p.no}</p> : <button className="btn" data-v="primary" style={{ width: '100%' }} disabled={!!busy} onClick={() => onAdd(p)}><Plus size={19} />{busy?.name === p.name ? 'Being added now' : busy ? 'Another one is being changed' : 'Add to Hermes'}</button>}
    <div style={{ margin: '18px 0' }}><Markdown strict text={p.about || 'No description.'} /></div>
    {p.issues.length > 0 && <div style={{ marginBottom: 16 }}><b>Known problems</b><Markdown strict text={p.issues.map((x) => `- ${x}`).join('\n')} /></div>}
    <dl className="list">{([['Made by', p.by], ['Trust', TIER[p.tier][1]], ['Version', p.version], ['Tools it adds', p.tools ? String(p.tools) : ''], ['Needs set up on the computer', p.needs.join(', ')]] as const).filter((x) => x[1]).map(([k, v]) => <div key={k} className="row"><dt className="muted" style={{ maxWidth: '42%' }}>{k}</dt><dd className="mid" style={{ margin: 0, textAlign: 'right', overflowWrap: 'anywhere' }}>{v}</dd></div>)}{p.repo && <a className="row" href={p.repo} target="_blank" rel="noreferrer"><span className="mid">See its code</span><ExternalLink size={19} className="muted" /></a>}</dl></>}</Sheet>;
}
/** The way in, from Settings. */
export function PluginRows() {
  const { data } = useLoad(loadPlugins, [], 'plugins');
  return <section className="sect"><h2>Hermes</h2><div className="list">{([[Plug, 'Plugins', tally(data), '/plugins'], [Store, 'Marketplace', 'Find something new for Hermes', '/marketplace']] as const).map(([I, l, h, to]) => <a key={to} className="row" {...link(to)}><I size={22} color="var(--accent-ink)" /><span className="mid"><b>{l}</b><span className="sm muted">{h}</span></span><ChevronRight size={20} className="muted" /></a>)}</div></section>;
}
