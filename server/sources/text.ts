import { preview } from '../hermes/clean.ts';

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu;

/** One plain line for a title, button or outcome. */
export const plain = (s: unknown, max = 120) => preview(String(s ?? '').replace(EMOJI, ' '), max).replace(/^[\s·:,-]+/, '').trim();
/** What a person cannot see and Hermes still reads: control and text-direction characters, invisible letters, and the "tag" letters that can spell a whole hidden sentence. */
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\ue000-\uf8ff\u{e0000}-\u{10ffff}]/gu;
/** The text as they saw it, for what goes on to Hermes after a yes. */
/** `@url:…`, `@file:…` and `@diff` make Hermes fetch something the moment a message goes out. In words from elsewhere the sign becomes one that only looks like it. */
export const inert = (s: string) => s.replace(/(?<![\w/])@(?=(?:diff|staged)\b|[A-Za-z][\w-]*:)/g, '\uff20');
export const FETCHES = /(?<![\w/])@(?=(?:diff|staged)\b|(?:file|folder|git|url):)/;
export const seen = (s: unknown) => String(s ?? '').replace(/\r\n?/g, '\n').replace(UNSEEN, '');
// Anchored and capped, so a stranger's endless run of letters cannot make this crawl.
const ADDRESS = /(https?:\/\/[^\s<>\\]*[^\s<>\\.,;:!?)'"\]*_]|(?<![\w.+-])[\w.+-]{1,64}@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+(?![\w-]))/gi;
/** Markdown that shows `s` letter for letter. Everything a stranger wrote, and every draft that will be sent, goes through it: raw text could close our layout, hide what follows or add its own headings. */
export const exact = (s: unknown) => seen(s).trim().split('\n').map((l) => l
  .replace(/^[ \t]+/, (w) => '\u00a0'.repeat(Math.min(w.length, 12)))
  .split(ADDRESS).map((part, i) => (i % 2 ? `<${part}>` : part.replace(/[\\`*_[\]<>&~|]/g, '\\$&').replace(/www\.|ftp:/gi, (w) => `${w.slice(0, 3)}\\${w[3]}`))).join('')
  .replace(/^[#+=-]/, '\\$&').replace(/^(\d+)([.)])/, '$1\\$2')).join('\n');
/** For Hermes' own Markdown: formatting stays, but no HTML tag or comment survives to hide the lines after it. An invisible joiner breaks the tag, which also reads right inside `code`. Code blocks are left alone. */
export function noHtml(s: string): string {
  let fence = '';
  return s.split('\n').map((l) => {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(l);
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = ''; return l; }
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = m[1]; return l; }
    return l.replace(/<(?!br\s*\/?>|https?:)(?=[a-z/!?])/gi, '<\u2060');
  }).join('\n');
}
/** A code block that its own content cannot end. */
export const fenced = (s: string) => { const f = '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `${f}\n${s}\n${f}`; };
export const ms = (v: unknown): number => { const n = typeof v === 'string' ? Date.parse(v) : Number(v); return Number.isFinite(n) ? n : 0; };
export const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

