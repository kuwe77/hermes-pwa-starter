import { useState } from 'react';
import { CreditCard, Eye, EyeOff, Globe, KeyRound, MapPin, Plus } from 'lucide-react';
import type { VaultItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { attempt } from '../lib/store.ts';
import { Bar, Confirm, Empty, Screen, Sheet, Skeleton, Trouble, useLoad } from '../ui/kit.tsx';

const host = (s: string | null) => (s ?? '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
/** Whole, with its www: Hermes only fills a page whose address is exactly this one. */
const place = (s: string | null) => (s ?? '').replace(/^https:\/\//, '').replace(/\/$/, '');
const GROUPS = [['login', 'Logins', Globe], ['payment', 'Cards', CreditCard], ['address', 'Addresses', MapPin]] as const;
/** Hermes' own vault. The computer never sends a saved password back, so there is nothing here that could show one. */
export function Vault() {
  const { data, error, reload } = useLoad(() => api<VaultItem[]>('/api/vault'), []); const [q, setQ] = useState(''); const [open, setOpen] = useState<VaultItem | 'new' | null>(null); const [going, setGoing] = useState<VaultItem | null>(null);
  const hits = data?.filter((v) => [v.label, v.site, v.username, v.more].join(' ').toLowerCase().includes(q.trim().toLowerCase())) ?? [];
  return <Screen bar={<Bar title="Vault" sub={data ? (data.length ? `${data.length} saved` : 'Nothing saved yet') : ' '} parent="/more"><button className="ib" aria-label="Add a login" onClick={() => setOpen('new')}><Plus size={25} /></button></Bar>}>
    {error && !data ? <Trouble error={error} retry={reload} /> : !data ? <Skeleton rows={6} /> : !data.length ? <Empty title="No logins yet" action={<button className="btn" data-v="primary" onClick={() => setOpen('new')}>Add a login</button>}>Save a username and password here and Hermes can sign in to that site for you.</Empty> : <>
      {(data.length > 7 || q) && <input className="field" type="search" placeholder="Search the vault" aria-label="Search the vault" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 18 }} />}
      {!hits.length && <Empty title="Nothing matches">Try part of the site or username.</Empty>}
      {GROUPS.map(([k, title, I]) => { const rows = hits.filter((v) => v.kind === k); return rows.length > 0 && <section key={k} className="sect"><h2>{title}</h2><div className="list">{rows.map((v) => { const second = k === 'login' ? v.username : v.more; const third = k === 'login' && place(v.site) !== v.label.toLowerCase() ? place(v.site) : ''; return <button key={v.id} className="row" onClick={() => setOpen(v)}><I size={22} color="var(--accent-ink)" /><span className="mid"><b className="clip">{v.label}</b>{second && <span className="sm muted clip">{second}</span>}{third && <span className="sm muted clip">{third}</span>}</span>{v.code && <span className="tag">Codes</span>}</button>; })}</div></section>; })}</>}
    {data && data.length > 0 && <p className="sm muted" style={{ marginTop: 18 }}>Kept encrypted on your computer. Hermes can fill these in on their own site, but never sees the password, and this app cannot show it either.</p>}
    {open && open !== 'new' && open.kind !== 'login' ? <Sheet title={open.label} onClose={() => setOpen(null)}><p>{open.more}</p><p className="sm muted" style={{ margin: '6px 0 18px' }}>Cards and addresses are added and changed on the computer.</p><button className="btn" data-v="danger" style={{ width: '100%' }} onClick={() => { setGoing(open); setOpen(null); }}>Remove</button></Sheet> : open && <Login item={open === 'new' ? null : (open as VaultItem)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} onRemove={(v) => { setOpen(null); setGoing(v); }} />}
    {going && <Confirm danger yes={`Remove ${going.label}`} text={`Hermes can no longer use ${going.label}. The vault keeps no copy, so you would have to type it in again.`} onClose={() => setGoing(null)} onYes={async () => { if (await attempt(api(`/api/vault/${going.id}`, { method: 'DELETE' }), 'Removed')) reload(); }} />}</Screen>;
}
function Login({ item, onClose, onDone, onRemove }: { item: VaultItem | null; onClose: () => void; onDone: () => void; onRemove: (v: VaultItem) => void }) {
  const [site, setSite] = useState(item?.site ?? ''); const [label, setLabel] = useState(item?.label ?? ''); const [username, setUsername] = useState(item?.username ?? ''); const [password, setPassword] = useState(''); const [see, setSee] = useState(false); const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const plain = { autoCapitalize: 'none', autoCorrect: 'off', autoComplete: 'off', spellCheck: false } as const; const name = label.trim() || host(site.trim());
  const save = async () => {
    setBusy(true); const full = { label: name, site: site.trim(), username: username.trim(), password, ...(code.trim() ? { code: code.trim() } : {}) };
    // Only what they changed goes back, so a password left empty stays the one that is saved.
    const p = item ? Object.fromEntries(Object.entries(full).filter(([k, v]) => v !== '' && v !== (item as any)[k])) : full;
    const ok = await attempt(api(item ? `/api/vault/${item.id}` : '/api/vault', { method: item ? 'PATCH' : 'POST', json: p }), item ? 'Saved' : `${name} is in the vault`); setBusy(false); if (ok) onDone();
  };
  const dirty = !item || !!password || !!code.trim() || site.trim() !== item.site || label.trim() !== item.label || username.trim() !== item.username;
  return <Sheet title={item ? item.label : 'New login'} onClose={onClose}><form style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
    <label className="f">Sign-in page<input className="field" type="text" inputMode="url" {...plain} required value={site} onChange={(e) => setSite(e.target.value)} placeholder="accounts.google.com" /><span className="sm muted" style={{ fontWeight: 400 }}>Copy it from the page where you type your password. Hermes only signs in at exactly this address.</span></label>
    <label className="f">Name<input className="field" autoComplete="off" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} placeholder={host(site.trim()) || 'Work Gmail'} /></label>
    <label className="f">Username or email<input className="field" {...plain} required value={username} onChange={(e) => setUsername(e.target.value)} /></label>
    <label className="f">{item ? 'New password' : 'Password'}<span className="eye"><input className="field" type={see ? 'text' : 'password'} {...plain} autoComplete="new-password" required={!item} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={item ? 'Leave empty to keep the saved one' : ''} /><button type="button" className="ib" aria-label={see ? 'Hide what I typed' : 'Show what I typed'} onClick={() => setSee(!see)}>{see ? <EyeOff size={20} /> : <Eye size={20} />}</button></span></label>
    <label className="f">{item?.code ? 'New code key' : 'Code key, if the site asks for a 6-digit code'}<input className="field" {...plain} value={code} onChange={(e) => setCode(e.target.value)} placeholder={item?.code ? 'Leave empty to keep the saved one' : 'The setup key from the site'} /></label>
    <button className="btn" data-v="primary" disabled={busy || !dirty || !site.trim() || !username.trim() || (!item && !password)}><KeyRound size={18} />{busy ? 'Saving' : 'Save'}</button>{item && <button type="button" className="btn" data-v="danger" onClick={() => onRemove(item)}>Remove</button>}</form></Sheet>;
}
