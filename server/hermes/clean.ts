import { OWNER } from '../config.ts';
import { readPointer, type Re } from '../../shared/reply.ts';

/** Turns a stored Hermes row into what a person actually typed or read. Pure, so it is tested on real shapes. */
const ATTACH = /^\[(?:Image|Video|Audio|File|Document|Voice)[^\]\n]*? attached at: ([^\]\n]+)\]\s*$/gim;
const REPLY_IMG = /^\[Replied-to [a-z]+ '[^'\n]*' saved at: ([^\]\n]+)\]\s*$/gim;
const DOC = /\[The user sent an? (?:document|video|audio|voice|file|image)[^\n]*?(?:saved at|available at): ((?:\/|[A-Za-z]:[\\/])[^\n]*?\.[A-Za-z0-9]{1,12})\.?(?=[\s\]])[^\n]*\]/g;
const MEDIA = /(?:^|\s)`?MEDIA:\s*(?:"([^"\n]+)"|((?:\/|~\/|[A-Za-z]:[\\/])[^\n`"]+?\.[A-Za-z0-9]{1,6}))`?(?=\s|$)/g;
const NOISE_START = /^\[(?:SKILL|CONTEXT COMPACTION|IMPORTANT|INTERNAL NOTIFICATION|Your active task list|Skills pruned|CURRENT RUN TIME|ASYNC DELEGATION|STILL IN PROGRESS|Note:)/;

/** How the note of this app's own plugin starts (plugin/hermes-pwa). Everything after it was written by the plugin, not by a person. */
const TOLD = /^\[The owner may read this in the Hermes app/m;

/** Starts what the PA page adds under an order (server/sources/pa.ts). They tapped the order; this part is for Hermes. */
export const PA_NOTE = '\n\n[From the PA page: ';
/** The words without that part. */
export const typed = (t: string) => { const i = t.lastIndexOf(PA_NOTE); return i > 0 && t.trimEnd().endsWith(']') ? t.slice(0, i) : t; };

/** In a Telegram group Hermes puts the sender's name in front of every message. */
const TAG = OWNER ? `[${OWNER}] ` : null; const TAGS = OWNER ? new RegExp(`^\\s*\\[${OWNER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\s?`, 'gm') : /(?!)/g;

/** A message with a picture is stored as a list of parts, and the picture itself is in there as text. Only the words may leave: one photo is easily 200 KB. */
export function wordsOf(raw: unknown): string {
  const t = String(raw ?? '');
  if (!t.startsWith('\0json:')) return t.replace(INLINE, '');
  try {
    const parts = JSON.parse(t.slice(6)); if (typeof parts === 'string') return parts.replace(INLINE, '');
    return (Array.isArray(parts) ? parts : [parts]).map((p) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : '')).filter(Boolean).join('\n\n').replace(INLINE, '');
  } catch { return ''; }
}
const INLINE = /data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]{200,}/g;

export interface Clean { text: string; paths: string[]; quote: Re | null; hidden: boolean }

export function cleanUser(raw: string): Clean {
  let t = wordsOf(raw);
  const paths: string[] = [];
  const steer = t.match(/^\[OUT-OF-BAND USER MESSAGE[^\n]*\n([\s\S]*?)\n?\[\/OUT-OF-BAND USER MESSAGE\]/);
  if (steer) t = steer[1];
  // Hermes puts this in front of what they write while it is busy.
  t = t.replace(/^Gateway message origin \(JSON data[^\n]*\n\{[^\n]*\}\nDo not guess a reply destination[^\n]*\n*/, '');
  // A compaction handoff can be merged in front of the real message; only what follows it was typed.
  const end = t.lastIndexOf('--- END OF CONTEXT SUMMARY');
  if (end >= 0) t = t.slice(t.indexOf('\n', end) + 1 || t.length);
  // A line Hermes puts before their words, such as after the model was changed. On its own it is not a message.
  t = t.replace(/^\s*\[Note: [^\n]*\]\s*\n(?=\s*\S)/, '');
  // Cron text carried in as context sits above the last line that carries the owner's name.
  if (/^\[(?:Cron delivery|SKILL|IMPORTANT|Your active task list|Skills pruned)/.test(t.trimStart())) {
    const i = TAG ? t.lastIndexOf(`\n${TAG}`) : -1;
    if (i >= 0) t = t.slice(i + 1);
    else return { text: '', paths, quote: null, hidden: true };
  }
  for (const re of [ATTACH, REPLY_IMG, DOC]) t = t.replace(re, (_m, p) => { paths.push(String(p).trim()); return ''; });
  // In a group the owner's name stands in front of the reply line.
  t = t.trimStart(); if (TAG && t.startsWith(`${TAG}[Replying to`)) t = t.slice(TAG.length); const pointed = readPointer(t); const quote = pointed?.re ?? null; if (pointed) t = pointed.rest;
  // With a picture, Hermes stores what its plugins told Hermes for this turn as if it had been typed.
  const told = t.search(TOLD); if (told >= 0) t = t.slice(0, told);
  t = typed(t);
  t = t.replace(TAGS, '').replace(/^\[screenshot\]\s*$/gim, '').replace(/\n?\[System: [\s\S]*?\](?=\n|$)/g, '').replace(/\n{3,}/g, '\n\n').trim();
  // The same picture can be named twice: where it arrived, and where it was put for this turn.
  const named = new Set<string>(); const once = paths.filter((p) => { const n = p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))); const k = /[0-9a-f]{8}/.test(n) ? n : p; return !named.has(k) && !!named.add(k); });
  return { text: t, paths: once, quote, hidden: (!t && !paths.length) || NOISE_START.test(t) };
}

export function cleanAssistant(raw: string): Clean {
  const paths: string[] = [];
  const t = wordsOf(raw)
    .replace(MEDIA, (_m, a, b) => { paths.push(String(a || b).trim()); return ''; })
    .replace(/^\s*\[\[audio_as_voice\]\]\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n').trim();
  const silent = /^\[?(?:SILENT|NO_REPLY)\]?$/i.test(t);
  return { text: silent ? '' : t, paths, quote: null, hidden: silent || (!t && !paths.length) };
}

/** One short line for lists and alerts: no markdown, no links, no code fences. */
export function preview(text: string, max = 140): string {
  // A drawing or code says nothing in one line, so it is only named when there are no words beside it.
  let block = ''; const words = text.replace(/```(\w*)[\s\S]*?(```|$)/g, (_m, kind: string) => { block ||= ({ chart: 'Chart', mermaid: 'Diagram' } as Record<string, string>)[kind] ?? 'Code'; return ' '; });
  const s = (words.trim() || block).replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?)?\s*$/gm, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, ' ')
    .replace(/^\s*[-*>#|]+\s*/gm, '').replace(/[*_`~|]+/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}
