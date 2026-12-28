import { useRef, type ReactNode } from 'react';
import { Under } from './kit.tsx';

/** The list and what is open on it. On a phone the list stays as it is while a chat lies over it, so Back shows that very same list and nothing is drawn or scrolled again.
    The chat comes first and in the same place in both layouts: turning the phone keeps it, and a card shown in both is found in the chat. */
export function Stack({ wide, chat, list, beside, rest }: { wide: boolean; chat: ReactNode; /** The whole page on a phone. */ list: ReactNode; /** Next to the chat on a big screen. */ beside?: ReactNode; /** There, when no chat is open. */ rest: ReactNode }) {
  // Opened straight from a notification there is no list yet, and drawing one would only hold the chat up.
  const seen = useRef(false); if (!wide && !chat) seen.current = true; if (wide) seen.current = false; const under = !!chat;
  return <>{wide && beside}{chat ?? (wide && rest)}{!wide && (!under || seen.current) && <div className="base" inert={under} data-under={under || undefined}><Under.Provider value={under}>{list}</Under.Provider></div>}</>;
}
