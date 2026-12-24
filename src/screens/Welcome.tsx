import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../lib/api.ts';
import { usePart } from '../lib/design.ts';
import { Scene } from '../ui/Scene.tsx';
import { toast } from '../lib/store.ts';
export function Welcome({ onIn }: { onIn: () => void }) {
  const Door = usePart('Door'); const [code, setCode] = useState(new URLSearchParams(location.search).get('code') ?? ''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [st, setSt] = useState<{ passkeys: boolean } | null>(null);
  useEffect(() => { void api('/api/auth/state').then(setSt, (e) => setErr(e.message)); }, []);
  const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Browser';
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f(); onIn(); } catch (e) { if ((e as Error).name !== 'NotAllowedError') setErr((e as Error).message); else toast('Cancelled'); } setBusy(false); };
  return <main className="door scroll">{Door ? <Door /> : <Scene view="door" />}<div><h1>Hermes</h1><form onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/auth/pair', { json: { code: code.trim(), name } })); }}>{st?.passkeys && <button type="button" className="btn" data-v="primary" style={{ minHeight: 52 }} disabled={busy} onClick={() => void run(async () => { const o = await api('/api/auth/passkey/login/options', { method: 'POST' }); await api('/api/auth/passkey/login/verify', { json: { ...(await startAuthentication({ optionsJSON: o.options ?? o })), name } }); })}><Fingerprint size={22} />Sign in with Face ID</button>}<label className="f">Pairing code<input className="field" inputMode="text" autoCapitalize="characters" autoCorrect="off" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="From your Mac" style={{ fontSize: 'var(--t-lg)', letterSpacing: '0.12em', minHeight: 54 }} /></label>{err && <p role="alert" style={{ color: 'var(--bad-ink)', fontWeight: 600 }}>{err}</p>}<button className="btn" data-v={st?.passkeys ? undefined : 'primary'} style={{ minHeight: 52 }} disabled={busy || code.trim().length < 6}>Connect this device</button><p className="sm muted">On the Mac, run <code>npm run pair</code> in the Hermes PWA folder. A code works once, for 10 minutes.</p></form></div></main>;
}
