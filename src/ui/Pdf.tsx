import { useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react';
import { percent } from '../lib/far.ts';
import { openBook, type Book } from '../lib/pdf.ts';
import { Ring } from './Far.tsx';

export interface Reading { /** 0 until it is open. */ page: number; pages: number; zoom: number; /** Which hit it shows, of how many. */ hit: number; hits: number; looking: boolean }
export const UNREAD: Reading = { page: 0, pages: 0, zoom: 1, hit: 0, hits: 0, looking: false };
export type PdfKeys = Pick<Book, 'zoom' | 'find' | 'next' | 'go'>;
/** A PDF, all its pages under each other. One finger scrolls, two make it larger, two taps go in on a spot. */
export function Pdf({ src, name, keys, tell }: { src: string; name: string; keys: Ref<PdfKeys | null>; tell: (r: Partial<Reading>) => void }) {
  const box = useRef<HTMLDivElement>(null); const leaves = useRef<HTMLDivElement>(null); const scrub = useRef<HTMLDivElement>(null); const mark = useRef<HTMLSpanElement>(null); const told = useRef(tell); told.current = tell;
  const [book, setBook] = useState<Book | null>(null); const [part, setPart] = useState(0); const [bad, setBad] = useState(false); const [ask, setAsk] = useState<{ again: boolean; use: (s: string) => void } | null>(null);
  useEffect(() => {
    const quit = new AbortController(); setBad(false);
    openBook({ box: box.current!, leaves: leaves.current!, scrub: scrub.current!, mark: mark.current! }, src, {
      page: (page, pages) => told.current({ page, pages }), load: setPart, zoomed: (zoom) => told.current({ zoom }), found: (hit, hits, done) => told.current({ hit, hits, looking: !done }),
      secret: (again) => new Promise((use) => setAsk({ again, use })),
    }, quit.signal).then((b) => { if (b && !quit.signal.aborted) setBook(b); }, (e) => { if (!quit.signal.aborted) { console.warn('[pdf]', e); setBad(true); } });
    return () => quit.abort();
  }, [src]);
  useImperativeHandle<PdfKeys | null, PdfKeys | null>(keys, () => book, [book]);
  const open = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const s = String(new FormData(e.currentTarget).get('secret') ?? ''); if (!s) return; ask!.use(s); setAsk(null); };
  return <div className="pdfw"><div className="pdfv" ref={box} tabIndex={0} role="document" aria-label={name}><div className="leaves" ref={leaves} /></div><div className="scrub" ref={scrub} aria-hidden="true"><span ref={mark} /></div>
    {bad ? <p className="pdfsay">This PDF could not be opened here. Download it, or open it in full.</p> : ask ? <form className="pdfsay" onSubmit={open}><label>{ask.again ? 'That is not the password. Try again.' : 'This PDF is locked. Type its password.'}<input key={String(ask.again)} className="field" type="password" name="secret" autoComplete="off" autoFocus /></label><button className="btn" data-v="primary">Open</button></form> : !book && <p className="pdfsay" role="status"><Ring n={part} size={26} /><span>{part > 0 && part < 1 ? percent(part) : 'Opening'}</span></p>}</div>;
}
