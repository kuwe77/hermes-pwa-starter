import { memo, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import type { Look, Mood } from '../room/Head.tsx';

export type { Mood } from '../room/Head.tsx';
const pic = (name: string) => new URL(`./crew/${name}.webp`, import.meta.url).href;
/** Where the eyes sit: the middle of each, and how big. The pictures with wings are drawn from further away, so there is room for them. */
const FAR: Partial<Record<Look, [number, number, number, number, number]>> = { hermes: [49.9, 61.1, 69.5, 58.4, 0.79], coral: [47, 61.8, 69.4, 58.6, 0.86] }; const NEAR = [46.7, 62.3, 71.5, 58.8, 1] as const;
const SHAPES: Record<Mood, ReactNode> = {
  look: <path d="M-6.700 5.400C-6.700-2.600-4.100-7-.1-7S6.600-2.400 6.700 5.800C6.500 7.700 4.200 7.500 3.400 5.400 2.600 1.900 1.700-.3-.1-.3S-2.700 2-3.600 5.200C-4.400 7.200-6.700 7.400-6.700 5.400Z" />,
  glad: <path d="M-7.200 5C-7.200-3.600-4.400-8-.1-8S7.100-3.400 7.200 5.400C7 7.400 4.500 7.200 3.700 5 2.800 1.300 1.800-1-.1-1S-3 1.600-3.900 4.800C-4.700 7-7.200 7-7.200 5Z" />,
  busy: <ellipse rx="4.200" ry="5.800" />, ask: <ellipse rx="5" ry="7.600" />, off: <path d="M-5.200-.6Q0 3.900 5.200-.8" className="shut" />,
};
/** The whole head shows at once: no eyes before the helmet, and no wing on its own. */
const drawn = (e: SyntheticEvent<HTMLImageElement>) => { const head = e.currentTarget.parentElement!; if ([...head.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth)) head.dataset.on = ''; };
/** One of Academy's own crew: a glossy helmet with a dark visor and live lime eyes. The eyes only show what is really going on. */
export const Mascot = memo(function Mascot({ look, mood = 'look', size, late = 0 }: { look: Look; mood?: Mood; size: number; /** So that they do not all blink at once. */ late?: number }) {
  const [ax, ay, bx, by, k] = FAR[look] ?? NEAR; const img = (name: string, part?: string) => <img src={pic(name)} className={part} width={size} height={size} alt="" decoding="sync" draggable={false} onLoad={drawn} />;
  const eye = (x: number, y: number) => <g transform={`translate(${x} ${y}) rotate(-6) scale(${k})`}><g className="lid">{SHAPES[mood]}</g></g>;
  return <span className="masc" data-mood={mood} style={{ width: size, height: size, '--late': `${-(late % 9)}s` } as CSSProperties} aria-hidden="true">{look === 'hermes' ? <>{img('wingr', 'wingr')}{img('hermes')}{img('wingl', 'wingl')}</> : img(look)}<svg viewBox="0 0 100 100"><g className="eyes">{eye(ax, ay)}{eye(bx, by)}</g></svg></span>;
});
/** The same, inside the small drawing of this design. */
export const Tiny = ({ look, x, y, s }: { look: Look; x: number; y: number; s: number }) => { const [ax, ay, bx, by, k] = FAR[look] ?? NEAR; return <svg x={x} y={y} width={s} height={s} viewBox="0 0 100 100">{(look === 'hermes' ? ['wingr', 'hermes', 'wingl'] : [look]).map((n) => <image key={n} href={pic(n)} width="100" height="100" />)}<g fill="#c9ff63">{[[ax, ay], [bx, by]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y}) rotate(-6) scale(${k * 1.15})`}>{SHAPES.look}</g>)}</g></svg>; };
