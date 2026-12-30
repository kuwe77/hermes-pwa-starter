import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CircleAlert, WifiOff } from 'lucide-react';
import { api, ApiFail, whenSignedOut } from './lib/api.ts';
import { startDesign, usePart } from './lib/design.ts';
import { forgetStays, hold } from './lib/place.ts';
import { fromAlert, go, roomLeft, screenRoom, useEntry, usePath, useWide } from './lib/router.ts';
import { connect, disconnect, forgetPhone, signedIn, useApp } from './lib/store.ts';
import { fetchShell, restart } from './lib/shell.ts';
import { expected, forgetUpdate, updatedTo, useUpdateState } from './lib/update.ts';
import { refreshPush } from './lib/push.ts';
import { talking } from './lib/voice.ts';
import type { Me } from '../shared/types.ts';
import { followDesign, useDesign } from './designs/index.tsx';
import { Bar, Empty, forgetPages, offer, Screen, Toasts, warm } from './ui/kit.tsx';
import { Desk } from './ui/Desk.tsx';
import { ChatMenu } from './ui/ChatMenu.tsx';
import { Scene, type View } from './ui/Scene.tsx';
import { Chat, Past } from './screens/Chat.tsx';
import { Inbox } from './screens/Inbox.tsx';
import { Today } from './screens/Today.tsx';
import { Files } from './screens/Files.tsx';
import { applyTheme, More, Search, Settings, Share, Usage } from './screens/More.tsx';
import { CronPage, Crons } from './screens/Crons.tsx';
import { FirstChat, front, holds } from './screens/Home.tsx';
import { BotPage, Bots } from './screens/Bots.tsx';
import { Events } from './screens/Events.tsx';
import { Pa } from './screens/Pa.tsx';
import { Vault } from './screens/Vault.tsx';
import { Plugins } from './screens/Plugins.tsx';
import { Update } from './screens/Update.tsx';
import { Call } from './screens/Call.tsx';
import { Welcome } from './screens/Welcome.tsx';

startDesign();
const NAMES: Record<string, string> = { inbox: 'Needs you', today: 'Today', files: 'Files', more: 'More', crons: 'Schedule', bots: 'Bots', events: 'Alerts', pa: 'PA', usage: 'Usage', settings: 'Settings', vault: 'Vault', update: 'Update', plugins: 'Plugins', marketplace: 'Plugins', search: 'Search', archive: 'Old chat' };
/** The chat at the front can change while they talk; the call stays with the one it started in. */
function AnyCall({ id }: { id: string }) { const [first] = useState(id); return <Call id={first} />; }
export function App() {
  const url = usePath(); const wide = useWide(); const path = url.split('?')[0]; const me = useApp((s) => s.me); const out = useApp((s) => s.signedOut); const linkState = useApp((s) => s.link); const waiting = useApp((s) => s.open?.filter(holds).length ?? 0); const fresh = useApp((s) => s.newBuild && !s.homeBar); const updating = useUpdateState(expected); const topics = useApp((s) => s.topics); const [down, setDown] = useState(''); const D = useDesign(); const Door = usePart('Door');
  // Back: everything where it was, before anything is painted.
  const entry = useEntry(); const room = useRef(() => {}); useLayoutEffect(() => { room.current(); hold(); }, [url, entry]);
  const enter = () => api<Me>('/api/me').then((m) => { signedIn(m); setDown(''); applyTheme(m.settings.theme); connect(); void refreshPush(m.vapidKey); setTimeout(() => void warm('today', () => api('/api/today')), 1500); if (path === '/pair') go('/', true); const now = updatedTo(); if (now && now === m.version) offer(`Updated to ${now}`, 'What is new', () => go('/update')); }, (e) => { if (e instanceof ApiFail && e.status === 401) useApp.setState({ signedOut: true }); else { setDown(e.message); if (useApp.getState().me) useApp.setState({ link: 'offline' }); } });
  useEffect(() => { whenSignedOut(() => { disconnect(); forgetPages(); forgetUpdate(); forgetStays(); forgetPhone(); useApp.setState({ signedOut: true, me: null }); }); void enter(); const h = (e: MessageEvent) => { if (e.data?.type !== 'open') return; const to = fromAlert(e.data.url, talking.topic); if ('go' in to) go(to.go); else if ('stay' in to) go(to.stay, true); else offer('This is about something else.', 'End call and open', () => go(to.ask)); }; navigator.serviceWorker?.addEventListener('message', h); return () => navigator.serviceWorker?.removeEventListener('message', h); }, []);
  useEffect(() => { if (!down) return; const t = setInterval(() => void enter(), 4000); return () => clearInterval(t); }, [down]);
  // A design picked on another device arrives here too.
  const design = me?.settings.design; useEffect(() => { if (design) followDesign(design); }, [design, path]);
  // iOS slides the page under the keyboard instead of resizing it; follow the visible area so the composer stays put.
  useEffect(() => { const v = window.visualViewport; if (!v) return; const f = () => { const h = document.documentElement; const full = Math.max(innerHeight, h.clientHeight); const r = roomLeft(v, full, screenRoom({ iosApp: (navigator as any).standalone === true && navigator.maxTouchPoints > 0, width: innerWidth, height: full, screenW: screen.width, screenH: screen.height }), !!document.activeElement?.matches('input, textarea, select, [contenteditable]')); if (!r) return; h.style.setProperty('--vh', `${r.vh}px`); h.style.setProperty('--kb', `${r.kb}px`); h.toggleAttribute('data-kb', r.typing); if (v.offsetTop) scrollTo(0, 0); }; f(); room.current = f; v.addEventListener('resize', f); v.addEventListener('scroll', f); const still = () => { if (scrollY) scrollTo(0, 0); }; addEventListener('scroll', still); return () => { removeEventListener('scroll', still); v.removeEventListener('resize', f); v.removeEventListener('scroll', f); }; }, []);
  if (out) return <><Welcome onIn={() => void enter()} /><Toasts /></>;
  if (!me) return <main style={{ position: 'relative', height: '100dvh', display: 'grid', placeItems: 'center' }}>{Door ? <Door /> : <Scene view="door" />}{down ? <Empty mark title="Cannot reach your computer">{down} Trying again by itself.</Empty> : <span className="vh">Opening</span>}</main>;
  const seg = path.split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } }); const topic = seg[0] === 't' ? seg[1] ?? null : null; const view: View = path === '/' ? (wide ? 'idle' : 'home') : path === '/today' ? 'today' : 'deep';
  // An icon shortcut says only "call Hermes"; which chat that is depends on what is here.
  if (seg[0] === 'call' && (seg[1] ?? 'dm') !== 'dm') return <><Call id={seg[1]} /><Toasts /></>;
  if (seg[0] === 'call' && topics && front(topics)) return <><AnyCall id={front(topics)!.id} /><Toasts /></>;
  const In = D.Inbox ?? Inbox; const Day = D.Today ?? Today; const Rest = D.More ?? More;
  const page = () => { switch (seg[0]) { case 'inbox': return <In />; case 'today': return <Day />; case 'files': return <Files key={url} />; case 'more': return <Rest />; case 'crons': return seg[1] ? <CronPage key={seg[1]} id={seg[1]} /> : <Crons />; case 'bots': return seg[1] ? <BotPage key={seg[1]} id={seg[1]} /> : <Bots />; case 'events': return <Events />; case 'pa': return <Pa />; case 'usage': return <Usage />; case 'settings': return <Settings />; case 'vault': return <Vault />; case 'update': return <Update />; case 'plugins': case 'marketplace': return <Plugins shop={seg[0] === 'marketplace'} />; case 'search': return <Search key={url} />; case 'archive': return <Past key={url} sid={seg[1]} />; case 'share': return <Share />; case 'call': return topics ? <Screen bar={<Bar title="Call" parent="/" />}><FirstChat mark /></Screen> : null; default: return null; } };
  const named = topics?.find((t) => t.id === topic)?.name ?? NAMES[seg[0]] ?? '';
  const old = linkState === 'old'; const lost = old || linkState === 'down' || (linkState === 'offline' && !updating);
  const banner = lost ? <div className="offline" role="status">{old ? <CircleAlert size={18} /> : <WifiOff size={18} />}{old ? 'Hermes is too old. Update it.' : linkState === 'offline' ? 'Computer out of reach. This may be old.' : 'Hermes is restarting. Messages wait.'}</div> : fresh ? <button className="offline" data-c="new" onClick={() => void fetchShell().finally(restart)}>The app was updated. Tap to open the new one.</button> : null;
  return <><D.Frame key={D.id} path={path} topic={topic} view={view} wide={wide} banner={banner} bare={!!(topic || seg[0] === 'archive') && !wide} waiting={waiting} chat={topic ? <Chat key={topic} id={topic} /> : null} page={path === '/' || topic ? null : page()} />{wide && <Desk name={named} waiting={waiting} />}<ChatMenu /><Toasts /></>;
}
