import { useEffect, useRef, type CSSProperties } from 'react';
import { register } from '../lib/design.ts';
import { link } from '../lib/router.ts';
import { Scene } from '../ui/Scene.tsx';
import { Stack } from '../ui/Stack.tsx';
import { Empty } from '../ui/kit.tsx';
import { TopicList } from '../screens/Home.tsx';
import type { Design } from './index.tsx';
import { isOn, many, PLACES, useNews, type Frame } from './nav.ts';

register('glass', ['#285d8a', '#0c1a2c']);
const First = () => <TopicList />;
function GlassFrame({ path, topic, view, wide, banner, bare, waiting, page }: Frame) {
  const fresh = useNews();
  // The focus pull: what they scroll over the open glass takes it out of focus, in step with their thumb.
  const app = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = app.current; const scene = el?.querySelector<HTMLElement>('.scene'); if (!el || !scene) return; scene.style.removeProperty('--focus'); if (view !== 'home' && view !== 'today') return; let t: ReturnType<typeof setTimeout>; /* A list that stayed under a chat may be scrolled already. */ const at = el.querySelector('.lay:not([data-off]) > .screen > .scroll')?.scrollTop; if (at) scene.style.setProperty('--focus', String(Math.min(1, at / 70)));
    const f = (e: Event) => { const s = e.target as HTMLElement; if (!s.matches?.('.app .screen > .scroll') || s.closest('.lay[data-off]')) return; scene.dataset.drag = ''; scene.style.setProperty('--focus', String(Math.min(1, Math.max(0, s.scrollTop / 70)))); clearTimeout(t); t = setTimeout(() => delete scene.dataset.drag, 160); };
    el.addEventListener('scroll', f, { capture: true, passive: true }); return () => { clearTimeout(t); el.removeEventListener('scroll', f, true); };
  }, [view]);
  return <div className="app" ref={app} data-note={banner ? true : undefined} data-bare={bare || undefined}><Scene view={view} note={!!banner} /><main>{banner}
    <div className={wide && page ? 'whole' : 'two'}><Stack wide={wide} beside={!page && <TopicList />} list={First} rest={<section className="screen" style={{ display: 'grid', placeItems: 'center', gridTemplateRows: '1fr' }}><Empty mark title="Pick a topic">Or call Hermes from the top left.</Empty></section>} /></div></main>
    <nav data-dock="" className="tabs" aria-label="Main" style={{ '--on': Math.max(0, PLACES.findIndex(([to]) => isOn(to, path, topic))) } as CSSProperties}>{PLACES.map(([to, l, I]) => <a key={to} aria-current={isOn(to, path, topic) ? 'page' : undefined} {...link(to)}><I size={24} strokeWidth={1.8} />{l}{to === '/inbox' && waiting > 0 && <span className="count">{many(waiting)}</span>}{to === '/more' && fresh && <span className="count new"><span className="vh">Update ready</span></span>}</a>)}</nav></div>;
}
const Preview = () => <svg className="mini" viewBox="0 0 120 150" aria-hidden="true"><rect width="120" height="150" fill="oklch(0.5 0.09 245)" /><circle cx="80" cy="34" r="17" fill="oklch(0.87 0.09 74)" />{Array.from({ length: 13 }, (_, i) => <rect key={i} x={i * 9.4} width="4.7" height="62" fill="#fff" opacity="0.09" />)}<rect y="50" width="120" height="100" fill="oklch(0.9 0.025 230)" /><rect x="9" y="42" width="102" height="80" rx="11" fill="#fff" opacity="0.86" />{[54, 73, 92, 111].map((y) => <g key={y}><circle cx="21" cy={y} r="4" fill="oklch(0.46 0.105 247)" opacity="0.5" /><rect x="31" y={y - 4} width="38" height="3.4" rx="1.7" fill="oklch(0.255 0.038 250)" /><rect x="31" y={y + 2} width="62" height="2.6" rx="1.3" fill="oklch(0.255 0.038 250)" opacity="0.32" /></g>)}<rect x="16" y="130" width="88" height="13" rx="6.5" fill="#fff" />{[27, 44, 60, 76, 93].map((x) => <circle key={x} cx={x} cy="136.5" r="2.4" fill="oklch(0.42 0.05 246)" />)}</svg>;
export const glass: Design = { id: 'glass', name: 'Glass', line: 'One light behind frosted panes', Preview, Frame: GlassFrame };
