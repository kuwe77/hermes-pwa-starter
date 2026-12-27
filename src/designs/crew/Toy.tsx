import { memo, type CSSProperties } from 'react';
import { symbol } from '../../ui/Mark.tsx';

/** What a toy is doing. It always comes from Hermes: a toy never pretends to be busy. */
export type Mood = 'idle' | 'working' | 'waiting' | 'off';
const COATS = { butter: ['oklch(0.86 0.15 90)', 'oklch(0.74 0.14 80)'], coral: ['oklch(0.72 0.16 32)', 'oklch(0.61 0.155 30)'], sky: ['oklch(0.79 0.095 228)', 'oklch(0.67 0.1 234)'], pink: ['oklch(0.82 0.1 2)', 'oklch(0.71 0.115 2)'], cream: ['oklch(0.94 0.028 95)', 'oklch(0.83 0.04 90)'], lime: ['oklch(0.86 0.16 122)', 'oklch(0.74 0.15 126)'], tang: ['oklch(0.78 0.145 58)', 'oklch(0.67 0.145 50)'], ice: ['oklch(0.9 0.06 190)', 'oklch(0.77 0.075 195)'] } as const;
type Coat = keyof typeof COATS; type Build = [coat: Coat, body: number, hat: number];
/** The main bot always looks the same. Every other bot gets a build of its own from its id. */
const CAST: Record<string, Build> = { default: ['butter', 0, 0] };
const sum = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
/** `n` fills all 32 bits, and a plain >> would read the larger half of them as negative. */
export const buildOf = (id: string): Build => { const n = sum(id); return CAST[id] ?? [(Object.keys(COATS) as Coat[])[n % 8], (n >>> 3) % 6, (n >>> 6) % 6]; };
export const coatOf = (id: string) => COATS[buildOf(id)[0]];

/** Each body: its outline, where the lens sits, and where the top is. */
const BODIES: [string, number, number][] = [
  ['M40 22h20a18 18 0 0 1 18 18v44a16 16 0 0 1-16 16H38a16 16 0 0 1-16-16V40a18 18 0 0 1 18-18z', 47, 22],
  ['M22 50a28 28 0 0 1 56 0v42a8 8 0 0 1-8 8H30a8 8 0 0 1-8-8z', 49, 22],
  ['M36 33h28a18 18 0 0 1 18 18v31a18 18 0 0 1-18 18H36a18 18 0 0 1-18-18V51a18 18 0 0 1 18-18z', 53, 33],
  ['M38 24h24a10 10 0 0 1 10 8l10 56a10 10 0 0 1-10 12H28a10 10 0 0 1-10-12l10-56a10 10 0 0 1 10-8z', 48, 24],
  ['M34 20h32a10 10 0 0 1 10 10v28h2a4 4 0 0 1 4 4v28a10 10 0 0 1-10 10H28a10 10 0 0 1-10-10V62a4 4 0 0 1 4-4h2V30a10 10 0 0 1 10-10z', 40, 20],
  ['M30 22h40a6 6 0 0 1 6 6v66a6 6 0 0 1-6 6H30a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z', 46, 22],
];
const HATS = [
  <path d="M50 24V10" stroke="currentColor" strokeWidth="3" />, <path d="M38 24l-6-11M62 24l6-11" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />, <path d="M30 21h40v5H30zM39 21v-7a11 9 0 0 1 22 0v7z" fill="currentColor" />,
  <path d="M57 26V9h12v17z" fill="currentColor" />, <path d="M37 24a13 13 0 0 1 26 0z" fill="oklch(0.97 0.03 95)" />, <path d="M35 25V18a15 9 0 0 1 30 0v7" fill="none" stroke="currentColor" strokeWidth="3.4" />,
];

/** A wind-up tin toy with one lens for an eye. Its key turns while it works, it hops on every real step, and it puts its hand up when it needs them. */
export const Toy = memo(function Toy({ id, name, mood = 'idle', beat = 0, size = 64, bust = false, label }: { id: string; name: string; mood?: Mood; beat?: number; size?: number; bust?: boolean; label?: string }) {
  const [coat, body, hat] = buildOf(id); const [paint, shade] = COATS[coat]; const [shape, eye, top] = BODIES[body]; const Icon = symbol(name, true); const clip = `lens-${id.replace(/\W/g, '')}-${size}${bust ? 'b' : ''}`;
  return <svg className="toy" data-mood={mood} width={size} height={bust ? size : size * 1.16} viewBox={bust ? `8 ${top - 16} 84 84` : '0 2 100 116'} style={{ '--late': `${(sum(id) % 50) / 10}s` } as CSSProperties} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <g className="hop" key={beat} data-hop={beat || undefined}>
      <g className="tin">
        {!bust && <path d="M37 98v12M63 98v12" stroke="currentColor" strokeWidth="9" />}{!bust && <path d="M26 109h17v8H26a4 4 0 0 1 0-8zM57 109h17a4 4 0 0 1 0 8H57z" fill="currentColor" />}
        <g className="key"><path d="M78 70h9" stroke="oklch(0.8 0.02 100)" strokeWidth="4" /><path className="wings" d="M88 70c-3-9 10-12 9-4 0 2-2 4-4 4 2 0 4 2 4 4 1 8-12 5-9-4z" fill="oklch(0.8 0.02 100)" stroke="oklch(0.62 0.02 110)" strokeWidth="1.5" /></g>
        <g transform={`translate(0 ${top - 22})`}>{HATS[hat]}{hat === 0 && <circle className="tip" fill="oklch(0.985 0.008 100)" cx="50" cy="9" r="5" />}</g>
        <path className="arm r" d="M76 82q9 3 8 13" fill="none" stroke={shade} strokeWidth="7.5" strokeLinecap="round" />
      </g>
      <path d={shape} fill={paint} /><path d={shape} fill={shade} clipPath={`url(#${clip}f)`} />
      <clipPath id={`${clip}f`}><rect x="0" y="90" width="100" height="20" /></clipPath>
      <circle cx="50" cy={eye} r="18" fill={shade} /><clipPath id={clip}><circle cx="50" cy={eye} r="14.5" /></clipPath>
      <g clipPath={`url(#${clip})`}><rect x="30" y={eye - 20} width="40" height="40" fill="oklch(0.985 0.008 100)" /><g className="iris"><circle cx="50" cy={eye} r="8" fill="oklch(0.24 0.03 160)" /><circle cx="53" cy={eye - 3} r="2.6" fill="oklch(0.985 0.008 100)" /></g><rect className="lid" x="30" y={eye - 45} width="40" height="30" fill={paint} /></g>
      {!bust && <><rect x="37" y="71" width="26" height="18" rx="4" fill="oklch(0.985 0.008 100)" /><Icon x={42} y={72} width={16} height={16} strokeWidth={2.3} color="oklch(0.3 0.03 160)" /></>}
      <path className="arm l" d="M24 82q-9 3 -8 13" fill="none" stroke={shade} strokeWidth="7.5" strokeLinecap="round" />
    </g>
  </svg>;
});
