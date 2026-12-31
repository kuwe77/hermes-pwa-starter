import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject, type TouchEvent } from 'react';
import { useLoads } from '../lib/far.ts';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { ChevronLeft, X } from 'lucide-react';
import { Strokes } from './Mark.tsx';
import { Ring } from './Far.tsx';
import { back } from '../lib/router.ts';
import { beforeRestart, hold } from '../lib/shell.ts';
import { calm } from '../lib/slide.ts';
import { onLive, useApp } from '../lib/store.ts';

export function Bar({ title, sub, parent, children, lead }: { title: ReactNode; sub?: ReactNode; parent?: string; children?: ReactNode; lead?: ReactNode }) {
  return <header className="bar" data-root={parent === undefined || undefined}>{parent !== undefined && <button className="ib" aria-label="Back" data-parent={parent} onClick={() => back(parent)}><ChevronLeft size={26} /></button>}{lead}<h1><div className="clip">{title}</div>{sub && <div className="sub clip">{sub}</div>}</h1>{children}</header>;
}
/** How a page uses a big screen. Nothing said is one column to read; a phone always gets one column. */
export type Lay = 'rows' | 'flow' | 'dash' | 'pair' | 'files' | 'cards' | 'day';
export function Screen({ bar, children, pad = true, lay }: { bar: ReactNode; children: ReactNode; pad?: boolean; lay?: Lay }) {
  return <section className="screen" data-lay={lay}>{bar}<div className="scroll">{pad ? <div className="pad"><div className="col">{children}</div></div> : children}</div></section>;
}
/** Dialogs that are open, newest last. Everything behind the top one is inert, so notices have to be drawn inside it. */
let layers: HTMLElement[] = []; const layerSubs = new Set<() => void>(); const setLayers = (n: HTMLElement[]) => { layers = n; layerSubs.forEach((f) => f()); };
/** This part of the page lies unseen under a chat. */
export const Under = createContext(false);
export function useDialog(ref: RefObject<HTMLDialogElement | null>, onClose?: () => void) {
  // A chat opened over the page this belongs to, from an alert for one, so it must not stay on top of that chat.
  const under = useContext(Under); useLayoutEffect(() => { if (under) onClose?.(); }, [under]);
  useEffect(() => { const d = ref.current!; d.showModal(); setLayers([...layers, d]); return () => { setLayers(layers.filter((x) => x !== d)); d.close(); }; }, [ref]);
}
export function Sheet({ title, onClose, near, children }: { title: string; onClose: () => void; /** Opens over the button it belongs to, on a big screen. */ near?: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useDialog(ref, onClose);
  // Drawn at the top of the page, so a sheet opened from a header does not take the header's colours.
  return createPortal(<dialog ref={ref} className={near ? 'sheet near' : 'sheet'} style={near && ({ '--from-r': `${Math.max(12, innerWidth - near.right)}px`, '--from-b': `${innerHeight - near.top + 10}px` } as CSSProperties)} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}><header><h2>{title}</h2><button className="ib" aria-label="Close" onClick={onClose}><X size={22} /></button></header><div className="scroll">{children}</div></dialog>, document.body);
}
/** Two-step button for anything public, paid or permanent. The second tap says what will happen. */
export function Confirm({ text, yes, danger, onYes, onClose }: { text: string; yes: string; danger?: boolean; onYes: () => void; onClose: () => void }) {
  return <Sheet title="Sure?" onClose={onClose}><p style={{ marginBottom: 18 }}>{text}</p><div style={{ display: 'grid', gap: 10 }}><button className="btn" data-v={danger ? 'dangerfill' : 'primary'} onClick={() => { onClose(); onYes(); }}>{yes}</button><button className="btn" onClick={onClose}>Not now</button></div></Sheet>;
}
/** Acts the moment the finger lifts. iOS makes a click out of a tap a little later, and drops it when the page is busy or something moves under the finger, which feels like a dead button. Mouse, keyboard and VoiceOver still arrive as a click. */
export const press = (run: () => void) => ({
  onClick: run,
  onTouchEnd: (e: TouchEvent<HTMLElement>) => {
    const t = e.changedTouches[0]; const r = e.currentTarget.getBoundingClientRect(); const near = 16;
    if (!e.cancelable || e.touches.length || !t || t.clientX < r.left - near || t.clientX > r.right + near || t.clientY < r.top - near || t.clientY > r.bottom + near) return;
    e.preventDefault(); run(); // no click follows, so it cannot land on what just opened
  },
});
export function Switch({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) { return <button type="button" className="sw" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} />; }
export function Seg<T extends string>({ value, options, set, label }: { value: T; options: [T, string][]; set: (v: T) => void; label: string }) { return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => set(v)}>{l}</button>)}</div>; }
export function Skeleton({ rows = 6, h = 60 }: { rows?: number; h?: number }) { return <div aria-hidden="true" style={{ display: 'grid', gap: 10 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h, opacity: 1 - i * 0.12 }} />)}</div>; }
export function Empty({ title, children, mark, action }: { title: string; children?: ReactNode; mark?: boolean; action?: ReactNode }) { return <div className="empty">{mark && <Strokes size={44} />}<b>{title}</b>{children && <p>{children}</p>}{action}</div>; }
export function Trouble({ error, retry }: { error: string; retry: () => void }) { return <Empty title="Could not load this" action={<button className="btn" onClick={retry}>Try again</button>}>{error}</Empty>; }
const useOffer = create<{ now: { text: string; label: string; run: () => void } | null }>(() => ({ now: null })); let offerEnds: ReturnType<typeof setTimeout> | undefined;
/** A notice with one thing to tap, such as Undo. */
export function offer(text: string, label: string, run: () => void) { useOffer.setState({ now: { text, label, run } }); clearTimeout(offerEnds); offerEnds = setTimeout(() => useOffer.setState({ now: null }), 9000); }
export function Toasts() {
  const t = useApp((s) => s.toasts); const o = useOffer((s) => s.now); const top = useSyncExternalStore((f) => { layerSubs.add(f); return () => layerSubs.delete(f); }, () => layers.at(-1) ?? null, () => null);
  const loads = useLoads((s) => s.loads); const seen = useLoads((s) => s.seen); const coming = loads.filter((l) => !seen[l.of]);
  const all = <div className="toasts" role="status" aria-live="polite">{coming.map((l) => <div key={l.key} className="toast" data-act={l.ready ? '' : undefined} data-far={l.ready ? undefined : ''}>{!l.ready && <Ring n={l.n} />}<span className="clip">{l.ready ? `${l.name} is ready` : `Getting ${l.name}`}</span>{l.ready && <button onClick={l.go}>Save</button>}</div>)}{o && <div className="toast" data-act="">{o.text}<button onClick={() => { useOffer.setState({ now: null }); o.run(); }}>{o.label}</button></div>}{t.map((x) => <div key={x.id} className="toast" data-c={x.bad ? 'bad' : undefined}>{x.text}</div>)}</div>;
  return top ? createPortal(all, top) : all;
}

/** What a main page last showed, so coming back to it draws at once and then freshens up. Emptied on sign out. */
export const lastPage = <T,>(keep: string) => (kept.get(keep) as T | undefined) ?? null; export const keepPage = (keep: string, v: unknown) => { kept.set(keep, v); };
const kept = new Map<string, unknown>(); /** Goes up on sign out, so nothing asked for before it is kept after it. */ let era = 0;
export const forgetPages = () => { era++; kept.clear(); };
export async function warm<T>(keep: string, fn: () => Promise<T>) { if (!kept.has(keep)) await fn().then((d) => { if (!kept.has(keep)) kept.set(keep, d); }, () => {}); }
/** Load once, reload on demand; keeps old data on screen while refreshing. `fresh`: it was read just now, so it is safe to edit from or to call something gone. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], keep?: string) {
  type Got = { of?: string; data: T | null; error: string | null; fresh: boolean }; const start = (): Got => ({ of: keep, data: (keep ? (kept.get(keep) as T) : null) ?? null, error: null, fresh: false });
  const [got, setGot] = useState<Got>(start); const [n, setN] = useState(0); const edits = useRef(0); const cur = (g: Got) => (g.of === keep ? g : start()); const { data, error, fresh } = cur(got);
  useEffect(() => { let on = true; const mine = era; const was = edits.current; fn().then(async (d) => {
    await calm(); if (mine !== era) return; if (was !== edits.current) { if (on) setN((x) => x + 1); return; } // changed here meanwhile, so this answer is older than what is shown
    if (keep) kept.set(keep, d); if (on) setGot({ of: keep, data: d, error: null, fresh: true }); }, (e) => { if (on) setGot((g) => ({ ...cur(g), error: e.message })); }); return () => { on = false; }; }, [...deps, n]);
  const setData = (v: T | null | ((was: T | null) => T | null)) => { edits.current++; setGot((g) => { const c = cur(g); const next = typeof v === 'function' ? (v as (was: T | null) => T | null)(c.data) : v; if (keep && next) kept.set(keep, next); return { ...c, data: next }; }); };
  return { data, error, fresh, setData, reload: () => setN((x) => x + 1) };
}
const typed = new Map<string, unknown>(); const typedSubs = new Set<() => void>();
// Kept only here, so the page does not start again by itself over it, and when they start it, it goes along.
let letGo: (() => void) | null = null; const guard = () => { if (typed.size) letGo ??= hold(); else { letGo?.(); letGo = null; } };
try { for (const [k, v] of JSON.parse(sessionStorage.getItem('typed') ?? '[]')) typed.set(k, v); sessionStorage.removeItem('typed'); guard(); } catch { /* then it starts empty */ }
beforeRestart(() => { if (typed.size) sessionStorage.setItem('typed', JSON.stringify([...typed])); });
/** Something they are typing that must outlive its place on the page, such as when the design changes under it. Setting it back to its start forgets it. */
export function useTyped<T>(id: string, start: T) {
  // Read from the one place, not copied: the same card can be on the list and in the chat over it.
  const read = () => (typed.has(id) ? (typed.get(id) as T) : start); const v = useSyncExternalStore((f) => { typedSubs.add(f); return () => typedSubs.delete(f); }, read, read);
  return [v, (n: T) => { if (n === start) typed.delete(id); else typed.set(id, n); guard(); typedSubs.forEach((f) => f()); }] as const;
}
/** It was sent, or there is nothing left to say it to. */
export function forgetTyped(id: string) { if (typed.delete(id)) { guard(); typedSubs.forEach((f) => f()); } }
/** A card that was settled somewhere else has no box any more to clear the words in. One put off until later keeps them. */
export const forgetSettled = (c: { id: string; state: string }) => { if (c.state === 'done' || c.state === 'closed') { forgetTyped(`card:${c.id}`); forgetTyped(`edit:${c.id}`); } };
onLive((e) => { if (e.type === 'card') forgetSettled(e.card); });
/** Older Safari cannot grow a text box by itself. */
export function useGrow(ref: RefObject<HTMLTextAreaElement | null>, text: string, /** Changes when its width does. */ width = '') { useLayoutEffect(() => { const a = ref.current; if (!a || CSS.supports('field-sizing', 'content')) return; a.style.height = 'auto'; a.style.height = `${a.scrollHeight}px`; }, [ref, text, width]); }
export function useNow(ms: number, on = true) { const [n, set] = useState(Date.now); useEffect(() => { if (!on) return; const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t); }, [ms, on]); return n; }
export async function copy(text: string) { try { await navigator.clipboard.writeText(text); return true; } catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } }
