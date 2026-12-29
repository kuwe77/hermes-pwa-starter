import { Check, ChevronRight, Mic as Icon } from 'lucide-react';
import { useState } from 'react';
import { chooseMic, chosenMic, picksItself, useMics } from '../lib/mic.ts';
import { Sheet } from './kit.tsx';

export function MicSheet({ silent, onPick, onClose }: { /** The one that gave no sound. */ silent?: string; onPick?: () => void; onClose: () => void }) {
  const { list, usual } = useMics(); const [now, setNow] = useState(chosenMic()); const on = now && list.some((m) => m.id === now.id) ? now.id : '';
  const row = (id: string, name: string, hint: string, pick: () => void) => <button key={id} className="row" role="radio" aria-checked={on === id} onClick={() => { pick(); setNow(chosenMic()); onPick?.(); onClose(); }}><Icon size={20} color="var(--accent-ink)" /><span className="mid"><b className="clip">{name}</b>{hint && <span className="sm muted clip">{hint}</span>}</span>{on === id && <Check size={20} color="var(--accent-ink)" />}</button>;
  return <Sheet title="Microphone" onClose={onClose}>{silent && <p style={{ marginBottom: 12 }}>No sound came from {silent}. Pick the one you speak into.</p>}
    {list.length ? <div className="list" role="radiogroup" aria-label="Microphone">{row('', 'Same as this computer', usual && `${usual} now`, () => chooseMic(null))}{list.map((m) => row(m.id, m.name, m.name === silent ? 'No sound' : '', () => chooseMic(m)))}</div> : <p className="muted">Press the voice button once and allow the microphone. Then the names show here.</p>}</Sheet>;
}
/** For the settings. A computer with one microphone has nothing to pick, and a phone picks for itself. */
export function MicRow() {
  const { list, usual } = useMics(); const [open, setOpen] = useState(false); const now = chosenMic(); const on = list.find((m) => m.id === now?.id); if (list.length < 2 || picksItself()) return null;
  return <><button className="row" onClick={() => setOpen(true)}><span className="mid"><b>Microphone</b><span className="sm muted clip">{on?.name ?? `Same as this computer${usual && `, ${usual} now`}`}</span></span><ChevronRight size={20} className="muted" /></button>{open && <MicSheet onClose={() => setOpen(false)} />}</>;
}
