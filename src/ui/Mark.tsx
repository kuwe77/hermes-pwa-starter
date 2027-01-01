import { memo } from 'react';
import { useDesignId, usePart } from '../lib/design.ts';
import { useApp } from '../lib/store.ts';
import { AudioLines, Bot, CodeXml, FileText, Globe, GraduationCap, HeartPulse, Languages, Layers, Lightbulb, Megaphone, MessageCircle, MessageSquareReply, MessagesSquare, ReceiptText, Scale, SquareTerminal, UserPlus, Wallet, type LucideIcon } from 'lucide-react';

/** The first word that fits picks the symbol, so a topic they rename keeps making sense. */
const FITS: [RegExp, LucideIcon][] = [
  [/^pa$/, Lightbulb],   [/invoice|resit|receipt|bill/, ReceiptText], [/pay|money|duit|bayar/, Wallet], [/quot|proposal/, FileText], [/auto comment|reply|balas/, MessageSquareReply], [/comment/, MessagesSquare],
  [/lead|prospect|crm/, UserPlus], [/\bads?\b|campaign|marketing/, Megaphone], [/idea/, Lightbulb], [/meeting|transcri|voice/, AudioLines], [/content|post|studio/, Layers], [/claude|codex|terminal/, SquareTerminal],
  [/legal|law/, Scale], [/academy|class|course|kelas/, GraduationCap], [/portfolio|website/, Globe], [/language|translat/, Languages], [/habit|health|sihat/, HeartPulse], [/\bdev|code/, CodeXml],
];
export const symbol = (name: string, bot = false): LucideIcon => FITS.find(([r]) => r.test(name.toLowerCase()))?.[1] ?? (bot ? Bot : MessageCircle);

/** Five strokes in the outline of the light: the app's own mark, and Hermes'. */
export function Strokes({ size = 28 }: { size?: number }) { return <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true"><path d="M4 11.2v5.6M9 6.6v14.8M14 4.4v19.2M19 6.6v14.8M24 11.2v5.6" /></svg>; }

/** One bot in a small space. `id` is its chat. */
export function Tiny({ id, name, size, busy }: { id: string; name: string; size: number; busy?: boolean }) {
  const Own = usePart('Tiny'); if (Own) return <Own id={id} name={name} size={size} busy={busy} />; const Icon = symbol(name, id !== 'dm');
  return <span className="tiny" data-busy={busy || undefined} style={{ width: size, height: size }} aria-hidden="true">{id === 'dm' ? <Strokes size={size * 0.62} /> : <Icon size={size * 0.56} strokeWidth={1.8} />}</span>;
}
/** The bots of a group, close together. Only the ones really at work look busy. */
export function Crowd({ id, size }: { id: string; size: number }) {
  const all = useApp((s) => s.topics?.find((t) => t.id === id)?.group?.members); const who = useApp((s) => s.turns[id]?.group?.who); const some = all?.slice(0, 3) ?? [];
  return <span className="crowd" data-n={some.length} style={{ width: size, height: size }} aria-hidden="true">{some.map((m) => <span key={m.id}><Tiny id={m.id} name={m.name} size={Math.round(size * (some.length > 2 ? 0.56 : 0.64))} busy={who?.some((w) => w.id === m.id)} /></span>)}</span>;
}
const SIZES: Record<string, [number, number]> = { room: [56, 38], crew: [44, 32], academy: [50, 38] };
export const Mark = memo(function Mark({ id, name, small }: { id: string; name: string; small?: boolean }) {
  const design = useDesignId(); const Own = usePart('Mark'); if (id.startsWith('group:')) return <span className={small ? 'mark s' : 'mark'}><Crowd id={id} size={(SIZES[design] ?? [42, 32])[small ? 1 : 0]} /></span>; if (Own) return <Own id={id} name={name} small={small} />;
  const Icon = symbol(name, id.startsWith('bot:')); const size = small ? 23 : 27;
  return <span className={small ? 'mark s' : 'mark'} aria-hidden="true">{id === 'dm' ? <Strokes size={size} /> : <Icon size={size} strokeWidth={1.6} />}</span>;
});
