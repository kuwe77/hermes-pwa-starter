import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, WifiOff } from 'lucide-react';
import { api, ApiFail, whenSignedOut } from './lib/api.ts';
import { startDesign, usePart } from './lib/design.ts';
import { forgetStays, hold } from './lib/place.ts';
import { fromAlert, go, roomLeft, screenRoom, useHere, useWide, type Here } from './lib/router.ts';
import { readPage } from './lib/shelf.ts';
import { rise, sink } from './lib/slide.ts';
import { connect, disconnect, forgetPhone, signedIn, useApp } from './lib/store.ts';
import { fetchShell, restart } from './lib/shell.ts';
import { expected, forgetUpdate, updatedTo, useUpdateState } from './lib/update.ts';
import { refreshPush } from './lib/push.ts';
import { talking } from './lib/voice.ts';
import { forgetLock, useLock } from './lib/lock.ts';
import type { Me } from '../shared/types.ts';
import { followDesign, useDesign, type Design } from './designs/index.tsx';
import { Bar, Empty, forgetPages, offer, Screen, Toasts, warm } from './ui/kit.tsx';
import { Desk } from './ui/Desk.tsx';
import { ChatMenu } from './ui/ChatMenu.tsx';
import { Draws, Where } from './ui/Stack.tsx';
import { Scene, type View } from './ui/Scene.tsx';
import { Chat, Past } from './screens/Chat.tsx';
import { Inbox } from './screens/Inbox.tsx';
import { Today } from './screens/Today.tsx';
import { Files, warmFiles } from './screens/Files.tsx';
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
import { Lock } from './screens/Lock.tsx';

startDesign();
const NAMES: Record<string, string> = { inbox: 'Needs you', today: 'Today', files: 'Files', more: 'More', crons: 'Schedule', bots: 'Bots', events: 'Alerts', pa: 'PA', usage: 'Usage', settings: 'Settings', vault: 'Vault', update: 'Update', plugins: 'Plugins', marketplace: 'Plugins', search: 'Search', archive: 'Old chat' };
/** The chat at the front can change while they talk; the call stays with the one it started in. */
function AnyCall({ id }: { id: string }) { const [first] = useState(id); return <Call id={first} />; }
const partsOf = (url: string) => url.split('?')[0].split('/').filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
/** Asked to call Hermes while there is no chat to call in yet. */
function NoCall() { const topics = useApp((s) => s.topics); return topics ? <Screen bar={<Bar title="Call" parent="/" />}><FirstChat mark /></Screen> : null; }
/** Every page by the first word of its address. */
const pages = (D: Design): Record<string, (id: string | undefined, url: string) => ReactNode> => {
  const In = D.Inbox ?? Inbox; const Day = D.Today ?? Today; const Rest = D.More ?? More;
  return { t: (id) => id && <Chat key={id} id={id} />, inbox: () => <In />, today: () => <Day />, files: (_, url) => <Files key={url} />, more: () => <Rest />, crons: (id) => (id ? <CronPage key={id} id={id} /> : <Crons />), bots: (id) => (id ? <BotPage key={id} id={id} /> : <Bots />), events: () => <Events />, pa: () => <Pa />, usage: () => <Usage />, settings: () => <Settings />, vault: () => <Vault />, update: () => <Update />, plugins: () => <Plugins shop={false} />, marketplace: () => <Plugins shop />, search: (_, url) => <Search key={url} />, archive: (id, url) => <Past key={url} sid={id} />, share: () => <Share />, call: () => <NoCall /> };
};
/** An address that leads nowhere shows the chats. */
const known = (all: object, url: string) => { const [a, b] = partsOf(url); return a in all && (a !== 't' || b) ? url : '/'; };
/** A call lies over the page they called from, so hanging up shows that very page. */
function Over({ on, children }: { /** There is a page under it. */ on: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null); const page = useRef(on); page.current = on;
  useLayoutEffect(() => { if (!page.current) return; const app = document.querySelector<HTMLElement>('.app'); app?.toggleAttribute('inert', true); rise(ref.current!); return () => { app?.toggleAttribute('inert', false); }; }, []);
  useEffect(() => { const el = ref.current!; return () => { if (document.querySelector('.app')) sink(el); }; }, []);
  return <div ref={ref} className="over">{children}</div>;
}
/** Behind the lock the app stays as it was, unseen, so nothing they were busy with is lost. Opened anew and still locked, there is nothing behind it yet. */
export function App() {
  const shut = useLock((s) => s.shut); const begun = useRef(false); if (!shut) begun.current = true;
  return <>{begun.current && <Inside />}<Lock /></>;
}
function Inside() {
  const real = useHere(); const wide = useWide(); const me = useApp((s) => s.me); const out = useApp((s) => s.signedOut); const linkState = useApp((s) => s.link); const waiting = useApp((s) => s.open?.filter(holds).length ?? 0); const fresh = useApp((s) => s.newBuild && !s.homeBar); const updating = useUpdateState(expected); const topics = useApp((s) => s.topics); const [down, setDown] = useState(''); const D = useDesign(); const Door = usePart('Door');
  const all = useMemo(() => pages(D), [D]); const Page = useMemo(() => function Page({ url }: { url: string }) { const [a, id] = partsOf(url); return all[a]?.(id, url) ?? null; }, [all]);
  // An icon shortcut says only "call Hermes"; which chat that is depends on what is here. During a call they are still on the page they called from.
  const [first, asked = 'dm'] = partsOf(real.url); const who = asked === 'dm' && topics ? front(topics)?.id : asked === 'dm' ? undefined : asked; const call = first === 'call' && !!who; const last = useRef<Here | null>(null); if (first !== 'call') last.current = real; const from = call ? last.current : real;
  const here = useMemo(() => from && { ...from, url: known(all, from.url), trail: from.trail.map((s) => ({ ...s, u: known(all, s.u) })) }, [from, all]); const where = useMemo(() => here && { here, away: call }, [here, call]); const path = (here?.url ?? real.url).split('?')[0];
  // Back: everything where it was, before anything is painted.
  const room = useRef(() => {}); useLayoutEffect(() => { room.current(); hold(); }, [real]);
  const enter = () => api<Me>('/api/me').then((m) => { signedIn(m); setDown(''); applyTheme(m.settings.theme); connect(); void refreshPush(m.vapidKey); setTimeout(() => void warm('today', () => api('/api/today')).then(warmFiles), 1500); if (location.pathname === '/pair') go('/', true); const now = updatedTo(); if (now && now === m.version) offer(`Updated to ${now}`, 'What is new', () => go('/update')); }, (e) => { if (e instanceof ApiFail && e.status === 401) useApp.setState({ signedOut: true }); else { setDown(e.message); if (useApp.getState().me) useApp.setState({ link: 'offline' }); } });
  useEffect(() => { whenSignedOut(() => { forgetLock(); disconnect(); forgetPages(); forgetUpdate(); forgetStays(); forgetPhone(); useApp.setState({ signedOut: true, me: null }); }); void enter(); const h = (e: MessageEvent) => { if (e.data?.type !== 'open') return; const to = fromAlert(e.data.url, talking.topic); if ('go' in to) go(to.go); else if ('stay' in to) go(to.stay, true); else offer('This is about something else.', 'End call and open', () => go(to.ask, true)); }; navigator.serviceWorker?.addEventListener('message', h); return () => navigator.serviceWorker?.removeEventListener('message', h); }, []);
  // While it is locked the computer sends this device nothing. What was missed comes in when it opens.
  const shut = useLock((s) => s.shut); const was = useRef(shut); useEffect(() => { if (shut === was.current) return; was.current = shut; if (shut) disconnect(); else if (useApp.getState().me) connect(); }, [shut]);
  useEffect(() => { if (!down) return; const t = setInterval(() => void enter(), 4000); return () => clearInterval(t); }, [down]);
  // A design picked on another device arrives here too.
  const design = me?.settings.design; useEffect(() => { if (design) followDesign(design); }, [design, path]);
  // The chat under the finger is fetched from the phone's own shelf before the finger is up again.
  useEffect(() => { const f = (e: TouchEvent) => { const m = /^\/t\/([^/?]+)/.exec((e.target as Element).closest?.('a')?.getAttribute('href') ?? ''); if (m) void readPage(decodeURIComponent(m[1])); }; document.addEventListener('touchstart', f, { passive: true }); return () => document.removeEventListener('touchstart', f); }, []);
  // iOS slides the page under the keyboard instead of resizing it; follow the visible area so the composer stays put.
  useEffect(() => { const v = window.visualViewport; if (!v) return; const f = () => { const h = document.documentElement; const full = Math.max(innerHeight, h.clientHeight); const r = roomLeft(v, full, screenRoom({ iosApp: (navigator as any).standalone === true && navigator.maxTouchPoints > 0, width: innerWidth, height: full, screenW: screen.width, screenH: screen.height }), !!document.activeElement?.matches('input, textarea, select, [contenteditable]')); if (!r) return; h.style.setProperty('--vh', `${r.vh}px`); h.style.setProperty('--kb', `${r.kb}px`); h.toggleAttribute('data-kb', r.typing); if (v.offsetTop) scrollTo(0, 0); }; f(); room.current = f; v.addEventListener('resize', f); v.addEventListener('scroll', f); const still = () => { if (scrollY) scrollTo(0, 0); }; addEventListener('scroll', still); return () => { removeEventListener('scroll', still); v.removeEventListener('resize', f); v.removeEventListener('scroll', f); }; }, []);
  if (out) return <><Welcome onIn={() => void enter()} /><Toasts /></>;
  if (!me) return <main style={{ position: 'relative', height: '100dvh', display: 'grid', placeItems: 'center' }}>{Door ? <Door /> : <Scene view="door" />}{down ? <Empty mark title="Cannot reach your computer">{down} Trying again by itself.</Empty> : <span className="vh">Opening</span>}</main>;
  const over = call && <Over key="call" on={!!here}><AnyCall key={asked} id={who} /></Over>; if (!here || !where) return <>{over}<Toasts /></>;
  const seg = partsOf(here.url); const topic = seg[0] === 't' ? seg[1] : null; const view: View = path === '/' ? (wide ? 'idle' : 'home') : path === '/today' ? 'today' : 'deep';
  const named = topics?.find((t) => t.id === topic)?.name ?? NAMES[seg[0]] ?? '';
  const old = linkState === 'old'; const lost = old || linkState === 'down' || (linkState === 'offline' && !updating);
  const banner = lost ? <div className="offline" role="status">{old ? <CircleAlert size={18} /> : <WifiOff size={18} />}{old ? 'Hermes is too old. Update it.' : linkState === 'offline' ? 'Computer out of reach. This may be old.' : 'Hermes is restarting. Messages wait.'}</div> : fresh ? <button className="offline" data-c="new" onClick={() => void fetchShell().finally(restart)}>The app was updated. Tap to open the new one.</button> : null;
  return <><Draws.Provider value={Page}><Where.Provider value={where}><D.Frame key={D.id} path={path} topic={topic} view={view} wide={wide} banner={banner} bare={!!(topic || seg[0] === 'archive') && !wide} waiting={waiting} page={path !== '/' && !topic} /></Where.Provider></Draws.Provider>{wide && !call && <Desk name={named} waiting={waiting} />}{!call && <ChatMenu />}{over}<Toasts /></>;
}
