import { memo, type CSSProperties } from 'react';
import type { Topic } from '../../../shared/types.ts';

/** Every head there is, and the clay it is made of. The pictures come from scripts/heads. */
export const CLAY = {
  hermes: '#2fafc0', coral: '#f29464', nova: '#a77be0', fern: '#5fb562', scholar: '#4f83ec', sky: '#86c5f2', lime: '#a9cc43', sand: '#e6cfa6', general: '#cfd4e0', bill: '#62cfa4', cash: '#f2bd35', ads: '#ef7ca2', lead: '#e65a48', chatty: '#c65cb4', thread: '#8d99b3', offer: '#d59a7c', notes: '#6f6ae0', idea: '#8fdcd3', code: '#d9734f', sprout: '#f4d8b4', royal: '#3f6fd8', bloom: '#f3a4b9', heart: '#b9a2f0', ribbon: '#58b7a0',
} as const;
export type Look = keyof typeof CLAY;
const ALL = Object.keys(CLAY) as Look[];
 const SPARE: Look[] = ['sprout', 'royal', 'bloom', 'heart', 'ribbon'];
export const MAIN = 'default';
const BOTS: Record<string, Look> = { [MAIN]: 'hermes' };
/** The first word that fits, so a chat about money keeps its coin when they rename it. */
const FITS: [RegExp, Look][] = [[/idea/, 'idea'], [/invoice|resit|receipt|bill/, 'bill'], [/pay|money|duit|bayar/, 'cash'], [/quot|proposal/, 'offer'], [/thread/, 'thread'], [/comment|reply|balas/, 'chatty'], [/lead|prospect|crm/, 'lead'], [/\bads?\b|campaign|marketing/, 'ads'], [/meeting|transcri|voice/, 'notes'], [/content|post|studio/, 'nova'], [/claude|codex|terminal|code/, 'code'], [/^general$/, 'general']];
const sum = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Gives everyone a head of their own. `known` are the ones already given: those never change, whatever is added, renamed or put away. */
export function cast(topics: Pick<Topic, 'id' | 'name' | 'kind' | 'lockedTo'>[], team: string[] = [], known: Record<string, string> = {}): Map<string, Look> {
  const bots = [...new Set([...team, ...topics.filter((t) => t.kind === 'bot').map((t) => t.id.slice(4))])];
  const out = new Map<string, Look>([['dm', 'hermes']]); const used = new Map<Look, number>(ALL.map((l) => [l, 0])); const take = (id: string, l: Look) => { out.set(id, l); used.set(l, used.get(l)! + 1); };
  for (const [b, l] of Object.entries(BOTS)) take(`bot:${b}`, l); for (const [id, l] of Object.entries(known)) if (l in CLAY && !out.has(id)) take(id, l as Look);
  // What the name asks for, else a spare one, else the one the fewest others have.
  const give = (id: string, want?: Look) => { if (out.has(id)) return; if (want && !used.get(want)) return take(id, want); const least = Math.min(...used.values()); const free = [...SPARE, ...ALL.filter((l) => !SPARE.includes(l))].filter((l) => used.get(l) === least); take(id, free[sum(id) % Math.min(free.length, SPARE.length)]); };
  const own = topics.filter((t) => t.id !== 'dm' && t.kind !== 'bot' && t.kind !== 'group' && !t.lockedTo); const fit = (t: (typeof own)[number]) => FITS.find(([r]) => r.test(t.name.toLowerCase()))?.[1]; const old = (a: { id: string }, b: { id: string }) => Number(a.id.slice(2)) - Number(b.id.slice(2)) || (a.id < b.id ? -1 : 1);
  for (const t of own.filter((t) => t.kind !== 'app').sort(old)) give(t.id, fit(t)); for (const b of [...bots].sort()) give(`bot:${b}`); for (const t of own.filter((t) => t.kind === 'app').sort(old)) give(t.id, fit(t));
  // A chat that belongs to one bot has that bot's face; only its mark differs.
  for (const t of topics) if (t.lockedTo) out.set(t.id, out.get(`bot:${t.lockedTo}`) ?? 'general');
  return out;
}
/** The heads given here for the first time, to be kept. */
export const fresh = (all: Map<string, Look>, topics: Pick<Topic, 'id' | 'lockedTo'>[], known: Record<string, string> = {}) => { const locked = new Set(topics.filter((t) => t.lockedTo).map((t) => t.id)); return Object.fromEntries([...all].filter(([id]) => id !== 'dm' && !known[id] && !locked.has(id) && !(id.startsWith('bot:') && BOTS[id.slice(4)]))); };

export type Mood = 'look' | 'glad' | 'busy' | 'ask' | 'off';
const Open = ({ x, y }: { x: number; y: number }) => <g className="lid" style={{ transformOrigin: `${x}px ${y}px` }}><ellipse cx={x} cy={y} rx="5.4" ry="5.7" fill="#f4f4f6" /><ellipse cx={x - 0.6} cy={y + 2.6} rx="4" ry="2.8" fill="#c9c9d1" opacity="0.5" /><circle className="pupil" cx={x + 2.5} cy={y - 1.9} r="3" fill="#050507" /></g>;
/** A clay head with live eyes. The eyes only ever show what is really going on. */
export const Head = memo(function Head({ look, mood = 'look', fresh, size, late = 0 }: { look: Look; mood?: Mood; /** Something new is waiting inside. */ fresh?: boolean; size: number; late?: number }) {
  const arc = (x: number, y: number, up: number) => <path d={`M${x - 4.9} ${y + 1.9 * up}Q${x} ${y - 5.6 * up} ${x + 4.9} ${y + 1.3 * up}`} />;
  return <span className="head" data-mood={mood} style={{ width: size, height: size, '--clay': CLAY[look], '--late': `${-(late % 9)}s` } as CSSProperties} aria-hidden="true"><img src={new URL(`./heads/${look}.webp`, import.meta.url).href} width={size} height={size} alt="" decoding="sync" draggable={false} onLoad={(e) => { e.currentTarget.parentElement!.dataset.on = ''; }} />
    <svg viewBox="0 0 100 100">{mood === 'glad' || mood === 'off' ? <g fill="none" stroke="#f4f4f6" strokeWidth="2.7" strokeLinecap="round">{arc(47.7, 61.7, mood === 'glad' ? 1 : -0.5)}{arc(72.7, 58.3, mood === 'glad' ? 1 : -0.5)}</g> : <><Open x={47.7} y={61.7} /><Open x={72.7} y={58.3} /></>}{fresh && <g className="spark" fill="none" stroke="var(--clay)" strokeWidth="3" strokeLinecap="round"><path d="M82 14.5l1.2-5.6" /><path d="M88.4 18.6l4.4-4.6" /><path d="M92 25l5.2-2" /></g>}</svg></span>;
});
