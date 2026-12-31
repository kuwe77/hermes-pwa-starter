import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Clock, Cpu, Search } from 'lucide-react';
import { api, ApiFail } from '../lib/api.ts';
import { isWide } from '../lib/router.ts';
import { toast, useApp } from '../lib/store.ts';
import { Confirm, Empty, press, Sheet, Skeleton, Trouble, useLoad } from './kit.tsx';
import { Logo } from './Limits.tsx';

export interface Model { model: string; provider: string; /** What Hermes calls the service. */ name: string; label: string }
type Choice = Pick<Model, 'model' | 'provider'>;
const E = encodeURIComponent; const LAST = 'models-last'; const KEEP = 5;
const id = (m: Choice) => `${m.provider}/${m.model}`;
/** What stood in the box of each chat last time, so that it does not first say "Model" and then change. */
const SAID = 'models-said'; type Said = Choice & { level?: string }; let said1: Record<string, Said> | null = null;
const allSaid = () => { if (!said1) try { said1 = JSON.parse(localStorage.getItem(SAID) ?? '{}') as Record<string, Said>; } catch { said1 = {}; } return said1!; };
function keepSaid(topic: string, m: Said) { const all = allSaid(); const was = all[topic]; if (was && id(was) === id(m) && was.level === m.level) return; delete all[topic]; all[topic] = m; for (const k of Object.keys(all).slice(0, -60)) delete all[k]; try { localStorage.setItem(SAID, JSON.stringify(all)); } catch { /* private browsing: it says Model first */ } }
/** A model's name as people say it, and what sets it apart from its twin: a bigger memory or a date. */
export function spoken(model: string): { name: string; tag: string } {
  const tags: string[] = []; const off = (re: RegExp) => { m = m.replace(re, (_, t: string) => { tags.unshift(t.toUpperCase()); return ''; }); }; let m = model.split('/').pop()!;
  off(/\[(\d+[mk])\]$/i); off(/-(\d+[mk])$/i); off(/-(\d{8})$/); const c = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(m);
  return { name: c ? `${c[1][0].toUpperCase()}${c[1].slice(1)} ${c[2]}${c[3] ? `.${c[3]}` : ''}` : m, tag: tags.join(' ') };
}
/** Short enough for a list down the side. Hermes' own names say how it is paid for, which only matters when two of them would read the same. */
export function services(options: Model[]): { id: string; name: string; models: Model[] }[] {
  const all = new Map<string, Model[]>(); for (const o of options) all.set(o.provider, [...(all.get(o.provider) ?? []), o]);
  const short = (p: string, name: string) => (/codex/.test(p) ? 'ChatGPT' : /^claude/.test(p) ? 'Claude Code' : name.replace(/\s*\(.*\)$/, '').split(' / ')[0]); const names = [...all].map(([p, l]) => short(p, l[0].name));
  return [...all].map(([p, models], i) => ({ id: p, name: names.filter((n) => n === names[i]).length > 1 ? models[0].name : names[i], models }));
}
/** Whose model it is, for its mark. */
export const maker = (m: Partial<Choice>) => { const s = `${m.provider ?? ''} ${m.model ?? ''}`.toLowerCase(); return /openrouter/.test(s) ? 'OpenRouter' : /claude|anthropic/.test(s) ? 'Claude' : /deepseek/.test(s) ? 'DeepSeek' : /codex|openai|\bgpt|chatgpt/.test(s) ? 'ChatGPT' : ''; };
const lastOnes = (): string[] => { try { const l = JSON.parse(localStorage.getItem(LAST) ?? '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : []; } catch { return []; } };
const remember = (...m: (Choice | null)[]) => { try { localStorage.setItem(LAST, JSON.stringify([...new Set([...m.filter((x) => !!x).map(id), ...lastOnes()])].slice(0, KEEP))); } catch {} };
/** `sends`: what the model really gets when it stops short of the chosen level. */
interface Effort { level: string; sends: string | null; levels: string[] }
interface Offer { current: Choice | null; options: Model[]; /** Null when this model does not think, or Hermes cannot say. */ reasoning?: Effort | null }
const LEVEL: Record<string, [name: string, short?: string]> = { none: ['Off'], minimal: ['Minimal', 'Min'], low: ['Low'], medium: ['Medium', 'Med'], high: ['High'], xhigh: ['Extra high', 'Extra'], max: ['Max'], ultra: ['Ultra'] };
export const levelName = (l: string, short = false) => { const [name, s] = LEVEL[l] ?? [l]; return short ? s ?? name : name; };

/** Which model answers in this chat, in the message box. One tap to another one. */
export function ModelKey({ topicId, tight }: { topicId: string; /** Someone is typing: the words get the room. */ tight: boolean }) {
  const said = useApp((s) => s.topics?.find((t) => t.id === topicId)?.model ?? null); const started = useApp((s) => !!s.topics?.find((t) => t.id === topicId)?.sessionId); const synced = useApp((s) => s.synced);
  // Asked again when a turn starts or ends: the level can be changed in Telegram too, and nothing else would say so.
  const busy = useApp((s) => (s.turns[topicId]?.state ?? 'idle') !== 'idle'); const line = useRef<Promise<unknown>>(Promise.resolve());
  const { data, setData, error, reload } = useLoad(() => (started ? line.current.then(() => api<Offer>(`/api/topics/${E(topicId)}/models`)) : Promise.resolve(null)), [topicId, said, started, synced, busy], `models:${topicId}`);
  const key = useRef<HTMLButtonElement>(null); const [open, setOpen] = useState<{ near?: DOMRect } | null>(null);
  // One at a time, so the last level tapped is the one that stays.
  const taps = useRef(0); const was = useRef<Effort | null>(null);
  const think = (level: string) => {
    const put = (r: Partial<Effort>) => setData((d) => d && { ...d, reasoning: d.reasoning && { ...d.reasoning, ...r } }); const mine = ++taps.current; was.current ??= data?.reasoning ?? null; put({ level, sends: null });
    line.current = line.current.then(async () => {
      if (mine !== taps.current) return;
      try { const r = await api<{ level: string; sends: string | null }>(`/api/topics/${E(topicId)}/reasoning`, { json: { level } }); if (was.current) was.current = { ...was.current, ...r }; if (mine === taps.current) { put(r); was.current = null; } }
      catch (e) { if (mine === taps.current) { toast((e as Error).message, true); if (was.current) put(was.current); was.current = null; reload(); } }
    });
  };
  const old = data ? undefined : allSaid()[topicId]; useEffect(() => { if (data?.current) keepSaid(topicId, { model: data.current.model, provider: data.current.provider, level: data.reasoning?.level }); }, [data, topicId]);
  const level = data ? data.reasoning?.level : old && (!said || said === old.model) ? old.level : undefined; const deep = level && level !== 'none' ? levelName(level) : '';
  const now = data?.current ?? (said ? { model: said, provider: old?.model === said ? old.provider : '' } : old ?? null); const mark = now && maker(now); const say = now && spoken(now.model);
  return <><button ref={key} type="button" className="modelkey" data-tight={tight || undefined} aria-label={say ? `Model: ${`${say.name} ${say.tag}`.trim()}${level ? `. Reasoning: ${levelName(level)}` : ''}` : 'Model'} aria-haspopup="dialog" title="Change model or reasoning" {...press(() => { reload(); setOpen({ near: isWide() ? key.current!.getBoundingClientRect() : undefined }); })}>{mark ? <Logo name={mark} size={17} /> : <Cpu size={17} />}<span className="clip">{say?.name ?? 'Model'}</span>{say && deep && <span className="deep">{deep}</span>}<ChevronDown size={14} /></button>
    {open && <Sheet title="Model" near={open.near} onClose={() => setOpen(null)}>{!started ? <Empty title="Say something first">Then you can choose the model for this chat.</Empty> : !data ? (error ? <Trouble error={error} retry={reload} /> : <Skeleton rows={6} h={46} />) : !data.options.length ? <Empty title="No models to pick from">Hermes is not offering any right now.</Empty> : <Models topicId={topicId} offer={data} typeFirst={!!open.near} onThink={think} onPick={(m) => { setData((d) => d && { ...d, current: m }); setOpen(null); }} onClose={() => setOpen(null)} />}</Sheet>}</>;
}
function Models({ topicId, offer, typeFirst, onThink, onPick, onClose }: { topicId: string; offer: Offer; typeFirst: boolean; onThink: (level: string) => void; onPick: (m: Choice) => void; onClose: () => void }) {
  const { current, options, reasoning } = offer; const [ask, setAsk] = useState<{ text: string; m: Model } | null>(null); const [busy, setBusy] = useState(''); const [q, setQ] = useState(''); const list = useRef<HTMLDivElement>(null); const find = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => services(options), [options]); const names = new Map(groups.map((g) => [g.id, g.name]));
  // The few that are used in turn, with the one in use always among them. Worked out once, so nothing moves under a finger.
  const [last] = useState(() => { const l = lastOnes().map((x) => options.find((o) => id(o) === x)).filter((x) => !!x); const cur = current && options.find((o) => id(o) === id(current)); return cur && !l.includes(cur) ? [cur, ...l] : l; });
  const [tab, setTab] = useState(() => (last.length > 1 ? 'last' : groups.find((g) => g.id === current?.provider)?.id ?? groups[0].id));
  // The dialog takes the focus when it opens, so this comes right after. On a phone it would only bring the keyboard up.
  useEffect(() => { if (!typeFirst) return; const t = setTimeout(() => find.current?.focus()); return () => clearTimeout(t); }, []);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean); const from = words.length > 0 || tab === 'last';
  /* "opus 5" means Opus 5, not Opus 4.5. */ const far = (m: Model) => !`${m.model} ${spoken(m.model).name}`.toLowerCase().includes(words.join(' '));
  const shown = words.length ? options.filter((m) => { const s = `${m.model} ${spoken(m.model).name} ${m.name} ${names.get(m.provider)}`.toLowerCase(); return words.every((w) => s.includes(w)); }).sort((a, b) => Number(far(a)) - Number(far(b))) : tab === 'last' ? last : groups.find((g) => g.id === tab)?.models ?? [];
  const pick = async (m: Model, confirm = false) => {
    if (current && id(m) === id(current)) return onClose(); setBusy(id(m));
    try { await api(`/api/topics/${E(topicId)}/model`, { json: { model: m.model, provider: m.provider, ...(confirm ? { confirm } : {}) } }); remember(m, current); onPick({ model: m.model, provider: m.provider }); }
    catch (e) { if (e instanceof ApiFail && e.code === 'confirm') setAsk({ text: e.message, m }); else toast((e as Error).message, true); } setBusy('');
  };
  const strip = useRef<HTMLDivElement>(null); useEffect(() => { strip.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, []);
  const show = (t: string) => { setTab(t); if (list.current) list.current.scrollTop = 0; };
  const step = (e: KeyboardEvent) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; const all = [...(list.current?.querySelectorAll<HTMLElement>('button') ?? [])]; if (!all.length) return; e.preventDefault(); const at = all.indexOf(document.activeElement as HTMLElement); all[Math.min(all.length - 1, Math.max(0, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))].focus(); };
  /** Arrows walk along the levels; nothing is chosen until Enter or Space. */
  const along = (e: KeyboardEvent) => { const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation(); const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button')]; all[Math.min(all.length - 1, Math.max(0, all.indexOf(document.activeElement as HTMLElement) + by))]?.focus(); };
  const Tab = ({ to, name, children }: { to: string; name: string; children: React.ReactNode }) => <button aria-pressed={tab === to} onClick={() => show(to)}>{children}<span>{name}</span></button>;
  return <div className="models" data-think={!!reasoning || undefined} data-find={words.length > 0 || undefined} onKeyDown={step}>
    <label className="mfind"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Find a model" placeholder="Find a model" ref={find} autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" value={q} onChange={(e) => { setQ(e.target.value); if (list.current) list.current.scrollTop = 0; }} onKeyDown={(e) => { if (e.key === 'Enter' && words.length && shown[0] && !busy && !e.nativeEvent.isComposing) { e.preventDefault(); void pick(shown[0]); } }} /></label>
    {!words.length && <div className="mwho" ref={strip} role="group" aria-label="Service">{last.length > 1 && Tab({ to: 'last', name: 'Recent', children: <Clock size={17} /> })}{groups.map((g) => { const k = maker({ provider: g.id }); return <span key={g.id}>{Tab({ to: g.id, name: g.name, children: k ? <Logo name={k} size={17} /> : <Cpu size={17} /> })}</span>; })}</div>}
    <div className="mlist scroll" ref={list} role="radiogroup" aria-label="Model">{shown.map((m) => { const on = !!current && id(m) === id(current); const s = spoken(m.model); return <button key={id(m)} role="radio" aria-checked={on} disabled={!!busy} onClick={() => void pick(m)}><span className="clip"><b>{s.name}</b>{s.tag && <span className="muted"> {s.tag}</span>}</span>{busy === id(m) ? <span className="sm muted">Switching</span> : from ? <span className="sm muted">{names.get(m.provider)}</span> : null}{on && <Check size={18} color="var(--accent-ink)" />}</button>; })}{!shown.length && <p className="muted">No model has that name.</p>}</div>
    {reasoning && <div className="mthink"><p><b>Reasoning</b><span className="sm muted">{reasoning.sends ? `Runs as ${levelName(reasoning.sends)} on this model` : 'Higher thinks longer'}</span></p>
      <div className="seg" role="radiogroup" aria-label="Reasoning" onKeyDown={along}>{reasoning.levels.map((l) => <button key={l} type="button" role="radio" aria-checked={l === reasoning.level} aria-pressed={l === reasoning.level} aria-label={levelName(l)} onClick={() => onThink(l)}>{levelName(l, true)}</button>)}</div></div>}
    <p className="sm muted">Only this chat changes.</p>
    {ask && <Confirm text={ask.text} yes={`Use ${spoken(ask.m.model).name}`} onYes={() => void pick(ask.m, true)} onClose={() => setAsk(null)} />}</div>;
}
