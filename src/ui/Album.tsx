import { createContext, useCallback, useEffect, useRef, useState } from 'react';
import type { FileItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { together } from '../lib/flight.ts';
import { isPic, type Shown } from './Reel.tsx';
import { Viewer } from './Viewer.tsx';

/** The chat a picture stands in, and all pictures in it so far, oldest first. */
export const Album = createContext<{ topicId: string; list: () => Shown[] } | null>(null);
/** An open file. A picture comes with the others around it, so that a swipe goes from one to the next. What is not on the screen yet is fetched as it comes near. */
export function Gallery({ file, near, topicId, onClose }: { file: Shown; near?: Shown[]; topicId?: string | null; onClose: () => void }) {
  const pic = isPic(file); const [now, setNow] = useState(file); const [all, setAll] = useState<Shown[]>(() => { const l = pic ? (near ?? []).filter(isPic) : []; return l.some((x) => x.id === file.id) ? l : [file]; }); const [more, setMore] = useState(pic && !!topicId); const busy = useRef(false);
  const i = all.findIndex((x) => x.id === now.id); const first = all[0];
  const older = useCallback(async () => {
    if (busy.current) return; busy.current = true; const p = new URLSearchParams({ kind: 'image,video', topicId: topicId!, missing: '0', limit: '60' }); if (first.at) p.set('before', String(first.at));
    const r = await api<{ items: FileItem[]; before: number | null }>(`/api/files?${p}`).catch(() => null); busy.current = false; if (!r) return setMore(false);
    setAll((l) => together(r.items.filter((x) => !x.missing).map(({ id, name, mime, kind, at }): Shown => ({ id, name, mime, kind, at })).reverse(), l)); if (!r.before) setMore(false);
  }, [first, topicId]);
  useEffect(() => { if (more && i < 3) void older(); }, [more, i, older]);
  return <Viewer file={now} all={pic ? all : undefined} more={more} whole={!more} onTurn={setNow} onClose={onClose} />;
}
