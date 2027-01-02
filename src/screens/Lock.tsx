import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Fingerprint, Hash } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { LockAnswer } from '../../shared/lock.ts';
import { LOCK_IDLE } from '../../shared/lock.ts';
import { api } from '../lib/api.ts';
import { unlock } from '../lib/push.ts';
import { usePart } from '../lib/design.ts';
import { followLock, lockNow, pinGone, tryPin, useLock } from '../lib/lock.ts';
import { attempt, toast } from '../lib/store.ts';
import { PinPad, type No } from '../ui/PinPad.tsx';
import { Scene } from '../ui/Scene.tsx';
import { Seg, Sheet, Switch } from '../ui/kit.tsx';
import { R } from './More.tsx';

const said = (r: { left?: number; wait?: number }): No => (r.wait ? { text: 'Too many wrong tries.', until: Date.now() + r.wait * 1000 } : { text: `Wrong PIN. ${r.left === 1 ? 'One try' : `${r.left} tries`} left.` });
const GOES = 240;
/** Lies over everything while this device is locked. */
export function Lock() {
  const shut = useLock((s) => s.shut); const [there, setThere] = useState(shut); if (shut && !there) setThere(true);
  useEffect(() => { if (shut || !there) return; const t = setTimeout(() => setThere(false), GOES); return () => clearTimeout(t); }, [shut, there]);
  return there ? <Shut going={!shut} /> : null;
}
function Shut({ going }: { going: boolean }) {
  const ref = useRef<HTMLDialogElement>(null); const Door = usePart('Door'); const [lost, setLost] = useState(false);
  useLayoutEffect(() => { const d = ref.current!; d.showModal(); d.focus(); return () => d.close(); }, []);
  // No key does anything to the app behind it, and Escape does not open it.
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') e.preventDefault(); e.stopPropagation(); }; addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true); }, []);
  return createPortal(<dialog ref={ref} className="door lockup" tabIndex={-1} aria-label="Hermes is locked" data-going={going || undefined} onCancel={(e) => e.preventDefault()} onClose={() => ref.current?.showModal()}>
    {!Door && <Scene view="door" />}
    <div className="scroll">{lost ? <Lost back={() => setLost(false)} /> : <><div className="locktop">{Door && <Door />}</div><div className="lockpad"><PinPad ask="Enter your PIN" enter={async (pin) => { const no = await tryPin(pin); return no && said(no); }} /><button className="btn" data-v="quiet" onClick={() => setLost(true)}>Forgot PIN?</button></div></>}</div>
  </dialog>, document.body);
}
/** A code from Hermes, or a passkey, says who they are as well as the PIN does. One tap with Tailscale does not: whoever holds the phone can do that. */
function Lost({ back }: { back: () => void }) {
  const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [keys, setKeys] = useState(false); useEffect(() => { void api('/api/auth/state').then((s) => setKeys(!!s.passkeys), () => {}); }, []);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f(); pinGone(); toast('PIN removed. You can set a new one in Settings.'); } catch (e) { setErr((e as Error).name === 'NotAllowedError' ? 'That was cancelled.' : (e as Error).message); setBusy(false); } };
  return <div className="locklost"><form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/auth/pair', { json: { code: code.trim() } })); }}>
    <h2>Forgot your PIN?</h2><p className="muted">Show that it is you, and the PIN is taken off this device. Your chats stay.</p>
    {keys && <button type="button" className="btn" data-v="primary" disabled={busy} onClick={() => void run(async () => { const o = await api('/api/auth/passkey/login/options', { method: 'POST' }); await api('/api/auth/passkey/login/verify', { json: { ...(await startAuthentication({ optionsJSON: o.options ?? o })) } }); })}><Fingerprint size={22} />Use {unlock()}</button>}
    <label className="f">Sign-in code<input className="field" inputMode="text" autoCapitalize="characters" autoCorrect="off" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="From your Hermes" /></label>
    {err && <p role="alert">{err}</p>}
    <button className="btn" data-v={keys ? undefined : 'primary'} disabled={busy || code.trim().length < 6}>Remove the PIN</button>
    <p className="sm muted">Ask your Hermes for a code for the app in your direct Telegram chat, or send it <code>/pwa code</code>. A code works once, for 10 minutes. Without Telegram, run <code>npm run pair</code> in the app's folder on the computer.</p>
    <button type="button" className="btn" data-v="quiet" onClick={back}>Back to the PIN</button></form></div>;
}

type Job = 'on' | 'change' | 'off';
const TITLE: Record<Job, string> = { on: 'Turn on PIN lock', change: 'Change PIN', off: 'Turn off PIN lock' };
/** Setting a PIN, changing it or taking it off. The one they have is always asked for first. */
function PinSheet({ job, onClose }: { job: Job; onClose: () => void }) {
  const [step, setStep] = useState<'was' | 'new' | 'again'>(job === 'on' ? 'new' : 'was'); const was = useRef(''); const one = useRef('');
  const done = (r: LockAnswer, text: string): No | null => { if (!r.ok) return said(r); followLock(r.lock); toast(text); onClose(); return null; };
  const enter = async (pin: string): Promise<No | null> => {
    if (step === 'was') {
      if (job === 'off') return done(await api<LockAnswer>('/api/lock/off', { json: { pin } }), 'PIN lock is off');
      const r = await api<LockAnswer>('/api/lock/open', { json: { pin } }); if (!r.ok) return said(r); was.current = pin; setStep('new'); return null;
    }
    if (step === 'new') { one.current = pin; setStep('again'); return null; }
    if (pin !== one.current) { setStep('new'); return { text: 'Those two were not the same.' }; }
    return done(await api<LockAnswer>('/api/lock/set', { json: { pin, was: was.current || undefined } }), job === 'on' ? 'PIN lock is on' : 'PIN changed');
  };
  return <Sheet title={TITLE[job]} onClose={onClose}><PinPad ask={step === 'was' ? 'The PIN you have now' : step === 'new' ? (job === 'on' ? 'Choose 4 digits' : 'Choose 4 new digits') : 'The same 4 again'} enter={enter} />{job !== 'off' && <p className="sm muted pinnote">If you forget it, a sign-in code from your Hermes lets you back in.</p>}</Sheet>;
}
const TIMES: [string, string][] = [['0', 'At once'], ['1', '1 min'], ['5', '5 min'], ['30', '30 min']];
/** In Settings. Both are off until they are turned on, and only for this device. */
export function LockRows() {
  const lock = useLock((s) => s.lock); const [job, setJob] = useState<Job | null>(null); const auto = lock?.after ?? null;
  const after = async (n: number | null) => { const r = await attempt(api<LockAnswer>('/api/lock/after', { json: { after: n } })); if (r?.ok) followLock(r.lock); };
  return <section className="sect"><h2>Lock</h2><div className="list">
    <R l="PIN lock" h={lock ? 'Asks each time Hermes is opened on this device' : 'Ask for 4 digits to open Hermes on this device'}><Switch label="PIN lock" on={!!lock} set={(x) => setJob(x ? 'on' : 'off')} /></R>
    {lock && <button className="row" onClick={() => setJob('change')}><Hash size={22} color="var(--accent-ink)" /><b className="mid">Change PIN</b><ChevronRight size={18} className="muted" /></button>}
    {lock && <R l="Lock it now"><button className="btn" data-s="sm" onClick={lockNow}>Lock</button></R>}
    {lock && <R l="Auto-lock" h={auto === null ? 'Also lock by itself when it is not used' : undefined}><Switch label="Auto-lock" on={auto !== null} set={(x) => void after(x ? 5 : null)} /></R>}
  </div>{auto !== null && <><h3 style={{ margin: '18px 0 8px', fontSize: 'var(--t-md)' }}>Lock after</h3><Seg label="Lock after" value={String(auto)} set={(x) => void after(Number(x))} options={TIMES} /><p className="sm muted" style={{ marginTop: 8 }}>{auto === 0 ? `As soon as you leave Hermes, and after ${LOCK_IDLE} minutes without a touch.` : `After ${auto === 1 ? 'a minute' : `${auto} minutes`} without a touch, also while Hermes is closed.`}</p></>}{job && <PinSheet job={job} onClose={() => setJob(null)} />}</section>;
}
