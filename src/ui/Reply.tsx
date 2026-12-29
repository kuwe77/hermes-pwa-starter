import { useEffect, useRef, type RefObject } from 'react';
import { CornerUpLeft, X } from 'lucide-react';
import type { TimelineItem } from '../../shared/types.ts';
import { flat, gist, RE_MAX, type Re } from '../../shared/reply.ts';
import { key, toast } from '../lib/store.ts';
import { SRC } from './CardView.tsx';

/** What Hermes is told about the message they answer. A card goes along whole, since Hermes has often never seen it. */
export function reOf(i: TimelineItem, by = 'Hermes'): Re {
  const id = key(i); const join = (all: (string | null | undefined | false)[]) => all.filter(Boolean).join('\n\n').slice(0, RE_MAX);
  const files = (m: { fileId: string; missing?: boolean }[]) => { const f = m.filter((x) => x.fileId && !x.missing).map((x) => x.fileId); return f.length ? { files: f } : {}; };
  if (i.type === 'event') return { id, kind: 'card', who: 'Alert', text: join([i.event.title, i.event.body, i.event.url]) };
  if (i.type === 'message') { const m = i.message; return { id, kind: m.role === 'you' ? 'you' : 'assistant', who: m.role === 'you' ? 'You' : m.by?.name ?? by, ...(m.by?.id ? { by: m.by.id } : {}), text: m.text.slice(0, RE_MAX) || m.media.map((x) => x.name).join(', '), ...files(m.media) }; }
  const c = i.card; const asks = c.source === 'question' || c.source === 'approval';
  return { id, kind: asks ? 'assistant' : 'card', who: c.label ?? SRC[c.source], text: join([c.title, c.body, ...(c.variants ?? []).map((v) => `${v.label}:\n${v.body}`), c.poll?.options.map((o) => `- ${o.label}`).join('\n'), c.result, c.link?.url]), ...files(c.media) };
}
/** Brings the quoted message back into view. Telegram does not say which one it was, so then its words have to do. */
export function seek(items: TimelineItem[], re: Re) {
  const want = flat(re.text).slice(0, 60); const same = (i: TimelineItem) => { if (want.length < 3) return false; const t = flat(reOf(i).text); return t.startsWith(want) || (want.length > 24 && t.includes(want)); };
  const hit = (re.id && items.find((i) => key(i) === re.id)) || items.findLast(same);
  const el = hit && document.querySelector<HTMLElement>(`[data-re="${CSS.escape(key(hit))}"]`);
  if (!el) return toast('That message is not on screen yet. It may be further up.');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.6 ? 'start' : 'center', behavior: still ? 'instant' : 'smooth' });
  el.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 900, delay: still ? 0 : 250, easing: 'ease-in-out' });
}

/** How far the finger has to go, and how far the message follows it. */
export const FAR = 56; const MOST = 84;
/** Which way a finger is going: null while it is too early to tell. Only a clear pull to the left is a reply; anything else stays a scroll. */
export const leaning = (dx: number, dy: number): 'reply' | 'other' | null => (Math.abs(dx) < 9 && Math.abs(dy) < 9 ? null : dx < 0 && -dx > Math.abs(dy) * 1.4 ? 'reply' : 'other');
/** Follows the finger one to one up to the point where letting go replies, then gets heavy. */
export const pulled = (dx: number) => { const d = Math.max(0, -dx - 9); return d <= FAR ? d : Math.min(MOST, FAR + (d - FAR) * 0.3); };
/** Something under the finger that moves sideways by itself, such as a wide table, or a box they are typing in. */
const slides = (from: Element, to: Element) => { for (let e: Element | null = from; e && e !== to.parentElement; e = e.parentElement) if (e.matches('textarea, input, select, audio, video') || (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))) return true; return false; };

/** Pull a message to the left to answer it. One set of listeners for the whole chat, and they never hold up scrolling. */
export function useSwipe(box: RefObject<HTMLElement | null>, onReply: (id: string) => void, there: boolean) {
  const mark = useRef<HTMLElement>(null); const run = useRef(onReply); run.current = onReply;
  useEffect(() => {
    const b = box.current; if (!b) return; let el: HTMLElement | null = null; let x = 0; let y = 0; let on = false; let far = false; let mute = 0;
    const show = (d: number) => {
      const m = mark.current; if (!el || !m) return;
      el.style.transform = d ? `translate3d(${-d}px, 0, 0)` : ''; m.style.setProperty('--p', String(Math.min(1, d / FAR))); m.toggleAttribute('data-far', d >= FAR);
    };
    const drop = () => { if (el && on) { const e = el; e.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'; mark.current?.setAttribute('data-back', ''); show(0); setTimeout(() => { e.style.transition = ''; }, 240); } el = null; on = false; far = false; };
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return drop();
      const t = e.touches[0]; const at = e.target as Element; const hit = at.closest?.<HTMLElement>('[data-re]') ?? null;
      el = hit && !slides(at, hit) ? hit : null; x = t.clientX; y = t.clientY; on = far = false;
    };
    const move = (e: TouchEvent) => {
      if (!el) return; const t = e.touches[0]; const dx = t.clientX - x; const dy = t.clientY - y;
      if (!on) {
        const way = leaning(dx, dy); if (!way) return; if (way === 'other' || getSelection()?.type === 'Range') { el = null; return; }
        on = true; el.style.transition = ''; const m = mark.current; const p = m?.offsetParent?.getBoundingClientRect(); const r = el.getBoundingClientRect(); const v = b.getBoundingClientRect();
        // Beside the part of a long card that is on screen, not beside its middle.
        if (m && p) { m.removeAttribute('data-back'); m.style.top = `${(Math.max(r.top, v.top) + Math.min(r.bottom, v.bottom)) / 2 - p.top}px`; }
      }
      const d = pulled(dx); show(d); if (d >= FAR !== far) { far = !far; if (far) navigator.vibrate?.(8); }
    };
    const end = () => { if (!el || !on) { el = null; return; } const id = far ? el.dataset.re : undefined; mute = Date.now() + 400; drop(); if (id) run.current(id); };
    // Some buttons in here post in public, so letting go of a swipe may never count as pressing one.
    const click = (e: MouseEvent) => { if (Date.now() < mute) { e.preventDefault(); e.stopPropagation(); } };
    const o = { passive: true }; b.addEventListener('touchstart', start, o); b.addEventListener('touchmove', move, o); b.addEventListener('touchend', end, o); b.addEventListener('touchcancel', drop, o); b.addEventListener('click', click, true);
    return () => { b.removeEventListener('touchstart', start); b.removeEventListener('touchmove', move); b.removeEventListener('touchend', end); b.removeEventListener('touchcancel', drop); b.removeEventListener('click', click, true); };
  }, [box, there]);
  return <i ref={mark} className="pullmark" aria-hidden="true"><CornerUpLeft size={20} /></i>;
}

/** In their bubble, above their words: the one they answered. */
export function Quoted({ re, onSeek }: { re: Re; onSeek: (re: Re) => void }) {
  return <button className="quoted" aria-label={`Answer to: ${gist(re.text).slice(0, 80)}. Go to it.`} onClick={() => onSeek(re)}><CornerUpLeft size={15} /><span>{re.who && re.kind !== 'you' && <b>{re.who}</b>}<span>{gist(re.text)}</span></span></button>;
}
/** Above the message box while they write. */
export function Replying({ re, onSeek, onClose }: { re: Re; onSeek: (re: Re) => void; onClose: () => void }) {
  return <div className="replying"><CornerUpLeft size={20} /><button className="mid" onClick={() => onSeek(re)}><b className="clip">Replying to {re.who === 'You' ? 'yourself' : re.who ?? 'a message'}</b><span className="sm muted clip">{gist(re.text)}</span></button><button type="button" className="ib" aria-label="Do not reply to this" onClick={onClose}><X size={20} /></button></div>;
}
