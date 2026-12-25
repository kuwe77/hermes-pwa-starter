import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../lib/api.ts';
import { deviceName, isApp, isIOS, unlock } from '../lib/push.ts';
import { usePart } from '../lib/design.ts';
import { Scene } from '../ui/Scene.tsx';
import { toast } from '../lib/store.ts';
export function Welcome({ onIn }: { onIn: () => void }) {
  const Door = usePart('Door'); const [code, setCode] = useState(new URLSearchParams(location.search).get('code') ?? ''); const [typing, setTyping] = useState(!!code); const [err, setErr] = useState(''); const [lost, setLost] = useState(''); const [busy, setBusy] = useState(false); const [st, setSt] = useState<{ passkeys: boolean; tailscale: 'owner' | 'other' | null } | null>(null);
  // Asked again when they come back from the Tailscale app, and every few seconds while it is still connecting. An app on the Home Screen has no reload button.
  const look = () => { if (!document.hidden) void api('/api/auth/state').then((s) => { setSt(s); setLost(''); }, (e) => setLost(e.message)); };
  useEffect(() => { look(); document.addEventListener('visibilitychange', look); return () => document.removeEventListener('visibilitychange', look); }, []);
  useEffect(() => { if (!lost) return; const t = setInterval(look, 4000); return () => clearInterval(t); }, [lost]);
  const name = deviceName(); const early = isIOS() && !isApp(); // Safari and the Home Screen app sign in apart, and only the app gets alerts.
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f(); onIn(); } catch (e) { if ((e as Error).name !== 'NotAllowedError') setErr((e as Error).message); else toast('Cancelled'); } setBusy(false); };
  const mine = st?.tailscale === 'owner'; const byCode = typing || !mine;
  const passkey = st?.passkeys && <button type="button" className="btn" data-v={mine ? undefined : 'primary'} style={{ minHeight: 52 }} disabled={busy} onClick={() => void run(async () => { const o = await api('/api/auth/passkey/login/options', { method: 'POST' }); await api('/api/auth/passkey/login/verify', { json: { ...(await startAuthentication({ optionsJSON: o.options ?? o })), name } }); })}><Fingerprint size={22} />Sign in with {unlock()}</button>;
  return <main className="door scroll">{Door ? <Door /> : <Scene view="door" />}<div><h1>Hermes</h1><form onSubmit={(e) => { e.preventDefault(); void run(() => (byCode ? api('/api/auth/pair', { json: { code: code.trim(), name } }) : api('/api/auth/tailscale', { json: { name } }))); }}>
    {!st && !lost ? <p role="status">One moment</p> : <>
      {early && <p><b>First add this page to your Home Screen.</b> Tap Share, then Add to Home Screen. Open Hermes from there and sign in. Signing in here counts for this browser only.</p>}
      {!mine && passkey}
      {byCode ? <>
        {st?.tailscale === 'other' && <p><b>This device is on another Tailscale account.</b> In the Tailscale app, sign in with the same account as on the computer, then come back here. Or use a code.</p>}
        <label className="f">Sign-in code<input className="field" inputMode="text" autoCapitalize="characters" autoCorrect="off" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder="From your Hermes" style={{ fontSize: 'var(--t-lg)', letterSpacing: '0.12em', minHeight: 54 }} /></label>
        {(err || lost) && <p role="alert" style={{ color: 'var(--bad-ink)', fontWeight: 600 }}>{err || lost}</p>}
        <button className="btn" data-v={st?.passkeys || early ? undefined : 'primary'} style={{ minHeight: 52 }} disabled={busy || code.trim().length < 6}>Connect this device</button>
        <p className="sm muted">No code, or has it run out? Ask your Hermes for a code for the app in your direct Telegram chat, or send it <code>/pwa code</code>. A code works once, for 10 minutes. Without Telegram, run <code>npm run pair</code> in the app's folder on the computer.</p>
      </> : <>
        {(err || lost) && <p role="alert" style={{ color: 'var(--bad-ink)', fontWeight: 600 }}>{err || lost}</p>}
        <button className="btn" data-v={early ? undefined : 'primary'} style={{ minHeight: 52 }} disabled={busy}>Sign in with Tailscale</button>
        {passkey}
        <p className="sm muted">This device is on the same Tailscale account as your computer, so you need no code.</p>
      </>}
      {mine && <button type="button" className="btn" data-v="quiet" disabled={busy} onClick={() => { setTyping(!typing); setErr(''); }}>{typing ? 'Use Tailscale instead' : 'Use a code instead'}</button>}
    </>}
  </form></div></main>;
}
