import { useEffect, useRef, useState, type KeyboardEvent as Press, type ReactNode } from 'react';
import { Bell, Bot, CalendarClock, ChartNoAxesColumn, Lightbulb, Plug, Search, Settings2, Vault, type LucideIcon } from 'lucide-react';
import type { SearchHit } from '../../shared/types.ts';
import { PLACES } from '../designs/nav.ts';
import { api } from '../lib/api.ts';
import { jump, useJump } from '../lib/jump.ts';
import { go } from '../lib/router.ts';
import { useApp } from '../lib/store.ts';
import { when } from '../lib/time.ts';
import { hitLink } from '../screens/More.tsx';
import { Mark } from './Mark.tsx';
import { useDialog } from './kit.tsx';

const E = encodeURIComponent;
export const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform ?? '');
export const JUMP_KEY = MAC ? '⌘K' : 'Ctrl K';
const PAGES: [string, string, LucideIcon][] = [...PLACES.slice(1, 4), ['/crons', 'Schedule', CalendarClock], ['/events', 'Alerts', Bell], ['/pa', 'PA', Lightbulb], ['/bots', 'Bots', Bot], ['/vault', 'Vault', Vault], ['/usage', 'Usage', ChartNoAxesColumn], ['/plugins', 'Plugins', Plug], ['/settings', 'Settings', Settings2]];
/** Every word typed is somewhere in it. */
export const fits = (name: string, q: string) => { const n = name.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => n.includes(w)); };
/** One up or down in whatever list stands beside the page. */
export function step(way: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLAnchorElement>('[data-walk] a[data-stop]')]; if (!all.length) return false;
  const at = all.findIndex((a) => a.hasAttribute('aria-current')); const next = all[at < 0 ? (way > 0 ? 0 : all.length - 1) : at + way]; if (!next) return true;
  next.click(); next.scrollIntoView({ block: 'nearest' }); return true;
}
const typing = () => !!document.activeElement?.matches('input:not([type=range]), textarea, select, [contenteditable]');

/** What a keyboard and a mouse add on a big screen, the same in every design. */
export function Desk({ name, waiting }: { name: string; waiting: number }) {
  const open = useJump((s) => s.open);
  useEffect(() => { document.title = `${waiting ? `(${waiting}) ` : ''}${name ? `${name} · ` : ''}Hermes`; return () => { document.title = 'Hermes'; }; }, [name, waiting]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { if (!useJump.getState().open && document.querySelector('dialog[open]')) return; e.preventDefault(); return jump(!useJump.getState().open); }
      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || document.querySelector('dialog[open]')) return;
      // In a box with words these keys move through the words.
      const a = document.activeElement; if (typing() && (a as HTMLTextAreaElement).value) return;
      if (step(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    };
    // A button that is only a picture says its name under the mouse.
    const over = (e: MouseEvent) => { const b = (e.target as Element).closest?.('.ib, .send, .tobottom'); const l = b?.getAttribute('aria-label'); if (l) b!.setAttribute('title', l); };
    // A file dropped beside the chat must not replace the app with that file.
    const drag = (e: DragEvent) => { if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } };
    addEventListener('keydown', key); addEventListener('mouseover', over); addEventListener('dragover', drag); addEventListener('drop', drag);
    return () => { removeEventListener('keydown', key); removeEventListener('mouseover', over); removeEventListener('dragover', drag); removeEventListener('drop', drag); jump(false); };
  }, []);
  return open ? <Jump onClose={() => jump(false)} /> : null;
}

interface Way { id: string; to: string; icon: ReactNode; name: string; hint?: string; group: string }
export function Jump({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null); useDialog(box); const list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(''); const [at, setAt] = useState(0); const [hits, setHits] = useState<{ of: string; all: SearchHit[] } | null>(null); const topics = useApp((s) => s.topics); const s = q.trim();
  useEffect(() => { if (s.length < 2) { setHits(null); return; } const c = new AbortController(); const t = setTimeout(() => api<SearchHit[]>(`/api/search?q=${E(s)}`, { signal: c.signal }).then((all) => setHits({ of: s, all }), () => {}), 220); return () => { clearTimeout(t); c.abort(); }; }, [s]);
  const chats = [...(topics ?? [])].sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)).filter((t) => fits(t.name, s)); const found = hits && fits(hits.of, s) ? hits.all : [];
  const ways: Way[] = [
    ...chats.slice(0, s ? 8 : 7).map((t) => ({ id: t.id, to: `/t/${E(t.id)}`, icon: <Mark id={t.id} name={t.name} small />, name: t.name, hint: t.unread ? `${t.unread} new` : t.last ? when(t.last.at) : undefined, group: 'Chats' })),
    ...PAGES.filter(([, l]) => fits(l, s)).map(([to, l, I]) => ({ id: to, to, icon: <I size={20} strokeWidth={1.8} />, name: l, group: 'Pages' })),
    ...found.slice(0, 6).map((h) => ({ id: h.sessionId + h.messageId, to: hitLink(h), icon: <Search size={18} strokeWidth={1.8} />, name: h.snippet, hint: [h.topicName ?? 'Older chat', when(h.at)].join(', '), group: 'Messages' })),
    ...(s.length > 1 ? [{ id: 'all', to: `/search?q=${E(s)}`, icon: <Search size={18} strokeWidth={1.8} />, name: `Search every message for “${s}”`, group: 'Messages' }] : []),
  ];
  const on = Math.min(at, ways.length - 1); useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [on]);
  const open = (w?: Way) => { if (!w) return; onClose(); go(w.to); };
  const key = (e: Press) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d) { e.preventDefault(); setAt((on + d + ways.length) % Math.max(1, ways.length)); } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); open(ways[on]); } };
  let group = '';
  return <dialog ref={box} className="sheet jump" aria-label="Jump to" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === box.current) onClose(); }}>
    <div className="jumpbox"><Search size={20} aria-hidden="true" /><input type="text" autoFocus autoComplete="off" spellCheck={false} role="combobox" aria-expanded="true" aria-controls="jump-list" aria-activedescendant={ways[on] ? `jump-${on}` : undefined} aria-label="Jump to a chat, page or message" placeholder="Jump to a chat, page or message" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={key} /></div>
    <div className="scroll" id="jump-list" role="listbox" aria-label="Places to go" ref={list}>{ways.map((w, i) => { const head = w.group !== group; group = w.group; return <div key={w.id} role="presentation">{head && <p className="jumphead" role="presentation">{w.group}</p>}<div id={`jump-${i}`} role="option" aria-selected={i === on} className="jumpto" onMouseMove={() => { if (i !== on) setAt(i); }} onClick={() => open(w)}><span className="jumpicon">{w.icon}</span><span className="clip">{w.name}</span>{w.hint && <span className="sm muted clip">{w.hint}</span>}</div></div>; })}{!ways.length && <p className="muted jumpnone">No chat or page has that name.</p>}</div>
    <p className="jumpfoot muted"><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>↵</kbd> open</span><span><kbd>{MAC ? '⌥' : 'Alt'}</kbd><kbd>↑</kbd><kbd>↓</kbd> next chat, anywhere</span></p>
  </dialog>;
}
