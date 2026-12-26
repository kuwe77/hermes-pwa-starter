import { useEffect, useState } from 'react';
import type { Card } from '../../shared/types.ts';
import { returned, useStay } from '../lib/place.ts';
import { useCardParam } from '../lib/router.ts';
import { useApp } from '../lib/store.ts';
import { full } from '../lib/time.ts';
import { holds } from './Home.tsx';
import { CardView } from '../ui/CardView.tsx';
import { Bar, Empty, Screen, Skeleton } from '../ui/kit.tsx';

const G: [string, string, Card['source'][]][] = [['all', 'All', []], ['ask', 'Questions', ['question', 'approval']], ['more', 'Updates', ['event', 'cron', 'custom']]];
const asks = (c: Card) => c.source === 'approval' || c.source === 'question';

export function Inbox() {
  const all = useApp((s) => s.open); const [g, setG] = useStay('needs', 'all'); const want = useCardParam(); const ready = !!all;
  const open = all?.filter(holds);
  useEffect(() => { if (want && ready && !returned()) document.getElementById(`card-${want}`)?.scrollIntoView({ block: 'center' }); }, [want, ready]);
  const has = (k: string) => (open ?? []).filter((c) => k === 'all' || G.find((x) => x[0] === k)![2].includes(c.source)); const shown = has(g).length ? g : 'all'; const list = has(shown).sort((a, b) => Number(asks(b)) - Number(asks(a)) || a.createdAt - b.createdAt); const groups = G.slice(1).filter(([k]) => has(k).length);
  return <Screen bar={<Bar title="Needs you" sub={open ? (open.length ? `${open.length} waiting, oldest from ${full(Math.min(...open.map((c) => c.createdAt)))}` : 'All clear') : ' '} />}>{!open ? <Skeleton rows={3} h={150} /> : <>
    {groups.length > 1 && <div className="chips" style={{ marginBottom: 16 }}>{[G[0], ...groups].map(([k, l]) => <button key={k} className="chip" aria-pressed={shown === k} onClick={() => setG(k)}>{l}<span data-num style={{ opacity: 0.75 }}>{has(k).length}</span></button>)}</div>}
    {open.length ? <div className="cards">{list.map((c) => <CardView key={c.id} card={c} showTopic />)}</div> : <Empty mark title="Nothing is waiting on you">Questions stay here until you answer.</Empty>}</>}</Screen>;
}

