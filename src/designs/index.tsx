import { useState, type ComponentType } from 'react';
import { SwatchBook } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { Settings } from '../../shared/types.ts';
import { applyDesign, due, setDue, switchDesign, useDesignId } from '../lib/design.ts';
import { attempt, useApp } from '../lib/store.ts';
import { Sheet } from '../ui/kit.tsx';
import { glass } from './glass.tsx';
import { crew } from './crew/index.tsx';
import { academy } from './academy/index.tsx';
import { room } from './room/index.tsx';
import type { Frame } from './nav.ts';

/** One whole look for the app: its frame, its pages and its colours. To add one, make a folder and put it in the list below. Pages left out are Glass's. */
export interface Design { id: string; name: string; line: string; /** A small drawing of its home page. */ Preview: ComponentType; Frame: ComponentType<Frame>; Inbox?: ComponentType; Today?: ComponentType; More?: ComponentType }
export const DESIGNS: Design[] = [room, glass, crew, academy];
export const useDesign = () => { const id = useDesignId(); return DESIGNS.find((d) => d.id === id) ?? room; };

const save = (id: string) => api<Settings>('/api/settings', { method: 'PATCH', json: { design: id } }).then((r) => { if (due() === id) setDue(''); useApp.setState((s) => (s.me ? { me: { ...s.me, settings: { ...s.me.settings, design: id } } } : {})); return r; });
/** The computer says which design they use. A choice made here that never reached it goes first, and nothing changes under something they are filling in. */
export function followDesign(theirs: string) {
  const mine = due(); if (mine && mine !== theirs) return void save(mine).catch(() => {}); if (mine) setDue('');
  if (!document.querySelector('dialog[open]') && !document.activeElement?.matches('input, textarea, select')) applyDesign(theirs);
}
export function DesignKey() { const [open, setOpen] = useState(false); return <><button className="ib" aria-label="Change design" onClick={() => setOpen(true)}><SwatchBook size={22} /></button>{open && <Picker onClose={() => setOpen(false)} />}</>; }
export function Picker({ onClose }: { onClose: () => void }) {
  const now = useDesignId();
  return <Sheet title="Design" onClose={onClose}><div className="looks">{DESIGNS.map((d) => <button key={d.id} className="look" aria-pressed={d.id === now} onClick={(e) => { if (d.id === now) { if (due()) void attempt(save(d.id)); return onClose(); } const r = e.currentTarget.getBoundingClientRect(); switchDesign(d.id, { x: r.x + r.width / 2, y: r.y + r.height / 2 }, onClose); setDue(d.id); void attempt(save(d.id)); }}><d.Preview /><span><b>{d.name}</b><span className="sm muted">{d.line}</span></span></button>)}</div></Sheet>;
}
