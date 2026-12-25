import { memo } from 'react';
import { usePart } from '../lib/design.ts';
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

export const Mark = memo(function Mark({ id, name, small }: { id: string; name: string; small?: boolean }) {
  const Own = usePart('Mark'); if (Own) return <Own id={id} name={name} small={small} />;
  const Icon = symbol(name, id.startsWith('bot:')); const size = small ? 23 : 27;
  return <span className={small ? 'mark s' : 'mark'} aria-hidden="true">{id === 'dm' ? <Strokes size={size} /> : <Icon size={size} strokeWidth={1.6} />}</span>;
});
