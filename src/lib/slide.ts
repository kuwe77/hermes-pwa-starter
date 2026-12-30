/** The way from the list into a chat and back, on a phone. Only `translate` and `opacity` move, with a plain curve, so the phone's graphics chip does it while the page is busy drawing the chat. */
const WAY = 'cubic-bezier(0.32, 0.72, 0, 1)'; const IN = 380; const OUT = 300; /** The list gives way by a little. */ const BACK = 0.22;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** What the page looked like just before it went: how far each part was scrolled, and where it was if it had not arrived yet. */
export interface Left { tops: [HTMLElement, number][]; x: number; solid: boolean }
/** In a design where the chat stands on the bare background, the list would show through it. There it only settles in. */
const solid = (page: HTMLElement) => !/^transparent$|[,/] ?0\)$/.test(getComputedStyle(page).backgroundColor);
/** What really has a box: a design may wrap the chat in something that has none. */
const boxOf = (page: HTMLElement) => (getComputedStyle(page).display === 'contents' ? page.firstElementChild as HTMLElement | null ?? page : page);
export const at = (page: HTMLElement): Left => ({ tops: [page, ...page.querySelectorAll<HTMLElement>('.scroll, .feed')].filter((e) => e.scrollTop > 0).map((e) => [e, e.scrollTop]), x: page.classList.contains('slidein') ? page.getBoundingClientRect().left - (page.parentElement?.getBoundingClientRect().left ?? 0) : 0, solid: solid(page) });
let stop = () => {};
/** Without this the page counts as wider while something comes in from its side, and the phone zooms out to fit it all in. */
const inside = (home: HTMLElement | null) => { if (home) home.style.overflow = 'clip'; return () => { if (home) home.style.overflow = ''; }; };
const run = (moves: Animation[], end: () => void) => { let done = false; stop = () => { if (done) return; done = true; for (const m of moves) m.cancel(); end(); }; const mine = stop; moves[0].onfinish = mine; setTimeout(mine, 900); };
export function come(page: HTMLElement, list: HTMLElement) {
  stop(); if (!page.animate) return; if (still()) { page.animate([{ opacity: 0 }, { opacity: 1 }], 160); return; } if (!solid(page)) { boxOf(page).animate([{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: WAY }); return; }
  const open = inside(list.parentElement); page.classList.add('slidein'); list.style.visibility = 'visible'; const o = { duration: IN, easing: WAY };
  run([page.animate([{ translate: '100% 0' }, { translate: '0 0' }], o), list.animate([{ translate: '0 0', opacity: 1 }, { translate: `${-BACK * 100}% 0`, opacity: 0 }], o)], () => { page.classList.remove('slidein'); list.style.visibility = ''; open(); });
}
/** `page` is no longer part of the app, so it is only shown: nobody can touch it and nothing in it runs. */
export function go(page: HTMLElement, list: HTMLElement, was: Left) {
  stop(); const home = list.parentElement; if (!home || !list.animate) return; if (!was.solid) { list.animate([{ opacity: 0 }, { opacity: 1 }], { duration: still() ? 140 : 200, easing: 'ease-out' }); return; } const box = document.createElement('div'); box.className = 'slideoff'; box.dataset.under = ''; box.inert = true; box.setAttribute('aria-hidden', 'true'); page.classList.remove('slidein'); box.append(page); const open = inside(home); home.append(box); for (const [e, top] of was.tops) e.scrollTop = top;
  if (still()) { run([box.animate([{ opacity: 1 }, { opacity: 0 }], 140)], () => { box.remove(); open(); }); return; }
  const o = { duration: OUT, easing: WAY }; const part = 1 - Math.min(1, was.x / Math.max(1, home.clientWidth));
  run([box.animate([{ translate: `${was.x}px 0` }, { translate: '100% 0' }], { ...o, fill: 'forwards' }), list.animate([{ translate: `${-BACK * 100 * part}% 0`, opacity: 1 - part }, { translate: '0 0', opacity: 1 }], o)], () => { box.remove(); open(); });
}
