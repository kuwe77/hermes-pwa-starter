import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { byPress } from '../lib/router.ts';
import { Under } from './kit.tsx';
import { at, come, go, type Left } from '../lib/slide.ts';

/** The list and what is open on it. On a phone the list stays as it is while a chat lies over it, so Back shows that very same list and nothing is drawn or scrolled again.
    The chat comes first and in the same place in both layouts: turning the phone keeps it, and a card shown in both is found in the chat. */
export function Stack({ wide, chat, list, beside, rest }: { wide: boolean; chat: ReactNode; /** The whole page on a phone. */ list: ReactNode; /** Next to the chat on a big screen. */ beside?: ReactNode; /** There, when no chat is open. */ rest: ReactNode }) {
  // Opened straight from a notification there is no list yet, and drawing one would only hold the chat up.
  const seen = useRef(false); if (!wide && !chat) seen.current = true; if (wide) seen.current = false; const under = !!chat;
  // On a phone the chat slides in over the list, and off it again. The chat itself is gone by then, so what slides off is what is left of it.
  const base = useRef<HTMLDivElement>(null); const page = useRef<HTMLElement | null>(null); const left = useRef<Left | null>(null); if (!under && page.current) left.current = at(page.current);
  useLayoutEffect(() => {
    const list = base.current; const was = page.current; page.current = !wide && under && list ? (list.previousElementSibling as HTMLElement | null) : null; if (wide || !list || !byPress()) return;
    if (page.current && !was) come(page.current, list); else if (was && !under && left.current) go(was, list, left.current); left.current = null;
  });
  return <>{wide && beside}{chat ?? (wide && rest)}{!wide && (!under || seen.current) && <div ref={base} className="base" inert={under} data-under={under || undefined}><Under.Provider value={under}>{list}</Under.Provider></div>}</>;
}
