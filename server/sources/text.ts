import { preview } from '../hermes/clean.ts';

const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu;

/** One plain line for a title, button or outcome. */
export const plain = (s: unknown, max = 120) => preview(String(s ?? '').replace(EMOJI, ' '), max).replace(/^[\s·:,-]+/, '').trim();
/** Control and text-direction characters can make a line read differently from what it is. */
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
// Anchored and capped, so a stranger's endless run of letters cannot make this crawl.
const ADDRESS = /(https?:\/\/[^\s<>\\]*[^\s<>\\.,;:!?)'"\]*_]|(?<![\w.+-])[\w.+-]{1,64}@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+(?![\w-]))/gi;
/** Markdown that shows `s` letter for letter. Everything a stranger wrote, and every draft that will be sent, goes through it: raw text could close our layout, hide what follows or add its own headings. */
export const exact = (s: unknown) => String(s ?? '').replace(/\r\n?/g, '\n').replace(UNSEEN, '').trim().split('\n').map((l) => l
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

