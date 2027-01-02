import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Delete } from 'lucide-react';
import { useNow } from './kit.tsx';

const LONG = 4; const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back'];
const left = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** What to say after a PIN that was not taken. `until`: no more tries before then. */
export interface No { text: string; until?: number }
/** Four dots and ten keys, the same wherever a PIN is typed. It goes off by itself at the fourth one. */
export function PinPad({ ask, enter }: { /** What to type now. */ ask: string; /** Nothing back: it was taken. */ enter: (pin: string) => Promise<No | null | void> | No | null | void }) {
  const [pin, setPin] = useState(''); const [no, setNo] = useState<No | null>(null); const [busy, setBusy] = useState(false); const [shakes, setShakes] = useState(0);
  const at = useNow(500, !!no?.until); const wait = no?.until && no.until > at ? no.until - at : 0; const here = useRef(true); useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  // What is typed between two drawings counts as well, so it is kept apart from what is shown.
  const now = useRef({ pin: '', off: false }); now.current.off = busy || wait > 0;
  const type = (k: string) => {
    const n = now.current; if (n.off) return; const next = k === 'back' ? n.pin.slice(0, -1) : (n.pin + k).slice(0, LONG); if (next === n.pin) return;
    n.pin = next; setPin(next); setNo((x) => (x?.until ? null : x && k !== 'back' ? null : x)); if (next.length < LONG) return;
    n.off = true; setBusy(true); void Promise.resolve(enter(next)).catch((e: Error): No => ({ text: e.message })).then((bad) => { if (!here.current) return; n.pin = ''; setPin(''); setBusy(false); setNo(bad ?? null); if (bad) setShakes((x) => x + 1); });
  };
  const key = useRef(type); key.current = type;
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.matches?.('input, textarea, select')) return; const k = e.key === 'Backspace' ? 'back' : e.key; if (!/^(\d|back)$/.test(k)) return; e.preventDefault(); e.stopPropagation(); key.current(k); };
    addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true);
  }, []);
  // A key counts as the finger comes down, so that fast typing with two thumbs loses none. A screen reader only sends the click.
  const down = useRef(0); const press = (k: string) => ({ onPointerDown: (e: PointerEvent) => { if (e.button) return; down.current = e.timeStamp; type(k); }, onClick: (e: { timeStamp: number }) => { if (e.timeStamp - down.current > 1200 || !down.current) type(k); down.current = 0; } });
  return <div className="pin" data-busy={busy || undefined}>
    <p className="pinask">{ask}</p>
    <div className="pindots" key={shakes} data-no={shakes && no ? '' : undefined} role="img" aria-label={`${pin.length} of ${LONG} digits`}>{Array.from({ length: LONG }, (_, i) => <i key={i} data-on={i < pin.length || undefined} />)}</div>
    <p className="pinsay" role="status" data-num>{wait ? `${no!.text} Try again in ${left(wait)}.` : no && !no.until ? no.text : ''}</p>
    <div className="pinkeys">{KEYS.map((k, i) => (k ? <button key={k} type="button" data-k={k} aria-label={k === 'back' ? 'Delete' : undefined} disabled={wait > 0 || (k === 'back' && !pin)} {...press(k)}>{k === 'back' ? <Delete size={26} strokeWidth={1.8} /> : k}</button> : <span key={i} />))}</div>
  </div>;
}
