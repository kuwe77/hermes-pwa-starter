import { useState } from 'react';

/** Pictures already shown since the app was opened. */
const shown = new Set<string>();
/** A small picture of a file. One seen before stands there at once, also in another list; a new one comes in softly over whatever holds its place. */
export function Thumb({ id, w = 360, onBad, ...rest }: { id: string; w?: number; onBad?: (el: HTMLImageElement) => void; draggable?: boolean }) {
  const src = `/api/files/${id}/thumb?w=${w}`; const [was] = useState(() => shown.has(src));
  return <img data-file={id} src={src} alt="" loading={was ? 'eager' : 'lazy'} decoding={was ? 'sync' : 'async'} {...rest} onLoad={(e) => { if (shown.has(src)) return; shown.add(src); e.currentTarget.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }); }} onError={(e) => onBad?.(e.currentTarget)} />;
}
