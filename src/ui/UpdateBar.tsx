import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { go, link, usePath } from '../lib/router.ts';
import { fetchShell, restart } from '../lib/shell.ts';
import { useApp } from '../lib/store.ts';
import { act, progress, running, useUpdate, useUpdateState } from '../lib/update.ts';
import { Under } from './kit.tsx';

const LATER = 'update-later'; const put = () => { try { return localStorage.getItem(LATER); } catch { return null; } };

/** At the bottom of the chats in every design, and only when there is a new version: one tap puts it in, and the same place says how it goes. */
export function UpdateBar() {
  const under = useContext(Under); const path = usePath(); /* What the phone kept from last time may be an update that is in place by now. */ const next = useApp((s) => (s.synced ? s.me?.update ?? null : null)); const built = useApp((s) => s.newBuild); const offline = useApp((s) => s.link === 'offline');
  const [later, setLater] = useState(put); const spot = !path.startsWith('/update'); const here = spot && !under; const wants = !!next && next !== later;
  // Somebody else may have started it, or it may still run after a visit to another page.
  // Followed to its end, also when the version that was ready is already the one that runs.
  const going = useUpdateState((s) => !!running(s.data)); const { data, busy, away } = useUpdate(here && (!!next || going)); const run = running(data); const failed = data?.run?.state === 'failed' && data.run.to === next;
  const shown = spot && (built || !!run || wants); const [opening, setOpening] = useState(false);
  // While this is here, the strip at the top does not say the same.
  // Under a chat it stays in its place, so the list keeps its length and Back finds it untouched.
  useLayoutEffect(() => { if (!shown || under) return; useApp.setState({ homeBar: true }); return () => useApp.setState({ homeBar: false }); }, [shown, under]);
  // The button that was pressed is gone, so the place on the page goes to what came instead.
  const text = useRef<HTMLAnchorElement>(null); const pressed = useRef(false); useEffect(() => { if (run && pressed.current) { pressed.current = false; if (document.activeElement === document.body || !document.activeElement) text.current?.focus({ preventScroll: true }); } }, [!!run]);
  if (!shown) return null;
  if (run) { const p = progress(run.step, away, offline); return <Box><a className="mid" ref={text} {...link('/update')}><b className="clip">Updating to {run.to}</b><span className="sm muted clip" role="status">{p.short}</span></a><span className="up-bar" role="progressbar" aria-label={`Updating to ${run.to}`} aria-valuemin={0} aria-valuemax={3} aria-valuenow={p.at}><i style={{ width: `${p.at * 30}%` }} /></span></Box>; }
  if (built) return <Box><b className="mid">The app was updated</b><button className="btn" data-v="primary" data-s="sm" disabled={opening} onClick={() => { setOpening(true); void fetchShell().finally(restart); }}>{opening ? 'Opening' : 'Open it'}</button></Box>;
  const v = next!; const byHand = !!data?.no;
  return <Box><a className="mid" {...link('/update')}><b className="clip">{failed ? 'Update failed' : <>Version {v}<span className="up-is"> is ready</span></>}</b><span className="sm muted clip">{failed ? `${data!.version} still runs` : byHand ? 'Hermes can put it in' : 'See what is new'}</span></a>
    {failed || byHand ? <button className="btn" data-v="primary" data-s="sm" onClick={() => go('/update')}>{failed ? 'See why' : 'See how'}</button>
      : <button className="btn" data-v="primary" data-s="sm" disabled={busy} onClick={() => { pressed.current = true; void act('/api/update', { version: v }); }}>{busy ? 'Starting' : 'Update'}</button>}
    <button className="ib" aria-label="Not now" title="Not now. It stays under More." onClick={() => { try { localStorage.setItem(LATER, v); } catch { /* then only until the next start */ } setLater(v); }}><X size={18} /></button></Box>;
}
const Box = ({ children }: { children: ReactNode }) => <section className="upd" aria-label="Update">{children}</section>;
