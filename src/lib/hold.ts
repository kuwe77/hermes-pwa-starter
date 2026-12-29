import { ask, type Asked, type Spot } from './chats.ts';

/** How long a finger rests before the options come, and how far it may slip meanwhile. */
export const LONG = 420; export const SLIP = 10;
const what = (el: Element | null, at?: Spot): Asked | null => { const e = el?.closest<HTMLElement>('[data-chat], [data-cat]'); return !e ? null : e.dataset.chat ? { chat: e.dataset.chat, part: 'menu', at } : { cat: e.dataset.cat!, at }; };
/** A button inside a row does its own thing, however long it is pressed. */
const own = (el: Element) => { const b = el.closest('button, input, textarea, select'); return !!b && !b.hasAttribute('data-cat'); };

/** Press and hold on a phone, a right click or the menu key on a computer: the same options, for every row that says which chat it is. One set of listeners for all of them, and they never hold up scrolling. */
export function watchHolds(doc: Document = document) {
  let timer: ReturnType<typeof setTimeout> | undefined; let row: HTMLElement | null = null; let from = { x: 0, y: 0 }; let touching = false; let fired = false;
  const rest = () => { clearTimeout(timer); timer = undefined; row?.removeAttribute('data-hold'); row = null; };
  const fire = (el: Element) => { rest(); const a = what(el); if (!a) return; fired = true; navigator.vibrate?.(8); ask(a); };
  const start = (e: TouchEvent) => {
    rest(); fired = false; touching = true; const el = e.target as Element; if (e.touches.length !== 1 || !el.closest || own(el)) return; const r = el.closest<HTMLElement>('[data-chat], [data-cat]'); if (!r) return;
    row = r; from = { x: e.touches[0].clientX, y: e.touches[0].clientY }; r.setAttribute('data-hold', ''); timer = setTimeout(() => fire(el), LONG);
  };
  const move = (e: TouchEvent) => { const t = e.touches[0]; if (timer && t && Math.hypot(t.clientX - from.x, t.clientY - from.y) > SLIP) rest(); };
  // The finger that opened the options must not also open the chat when it lifts.
  const end = (e: TouchEvent) => { rest(); if (fired && e.cancelable) e.preventDefault(); if (!e.touches.length) setTimeout(() => { touching = false; }, 60); };
  const click = (e: MouseEvent) => { if (!fired) return; fired = false; if (what(e.target as Element)) { e.preventDefault(); e.stopPropagation(); } };
  const menu = (e: MouseEvent) => {
    const el = e.target as Element; if (!el.closest || e.shiftKey) return; const keys = e.clientX === 0 && e.clientY === 0; const r = (el.closest('[data-chat], [data-cat]') as HTMLElement | null)?.getBoundingClientRect(); if (!r) return;
    e.preventDefault(); // Android asks this way too, in the middle of a hold.
    if (touching || (e as PointerEvent).pointerType === 'touch') { if (!fired && !own(el)) fire(el); return; }
    ask(what(el, keys ? { x: r.left + 24, y: r.top + r.height / 2 } : { x: e.clientX, y: e.clientY }));
  };
  doc.addEventListener('touchstart', start, { passive: true }); doc.addEventListener('touchmove', move, { passive: true }); doc.addEventListener('touchend', end); doc.addEventListener('touchcancel', end); doc.addEventListener('scroll', rest, { capture: true, passive: true }); doc.addEventListener('click', click, true); doc.addEventListener('contextmenu', menu);
  return () => { rest(); doc.removeEventListener('touchstart', start); doc.removeEventListener('touchmove', move); doc.removeEventListener('touchend', end); doc.removeEventListener('touchcancel', end); doc.removeEventListener('scroll', rest, true); doc.removeEventListener('click', click, true); doc.removeEventListener('contextmenu', menu); };
}
