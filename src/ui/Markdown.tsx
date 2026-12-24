import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { Lexer, Parser, Renderer, type Token, type Tokens } from 'marked';
import { Check, Copy, WrapText } from 'lucide-react';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import js from 'highlight.js/lib/languages/javascript';
import ts from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import py from 'highlight.js/lib/languages/python';
import sql from 'highlight.js/lib/languages/sql';
import yaml from 'highlight.js/lib/languages/yaml';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import { copy } from './kit.tsx';
import { Mermaid } from './Mermaid.tsx';
import { Chart, parseChart } from './Chart.tsx';

for (const [k, l] of Object.entries({ bash, javascript: js, typescript: ts, json, python: py, sql, yaml, xml, css })) hljs.registerLanguage(k, l);
hljs.registerAliases(['sh', 'zsh', 'shell'], { languageName: 'bash' }); hljs.registerAliases(['js', 'jsx'], { languageName: 'javascript' }); hljs.registerAliases(['tsx', 'ts'], { languageName: 'typescript' }); hljs.registerAliases(['html', 'svg'], { languageName: 'xml' });
DOMPurify.addHook('afterSanitizeAttributes', (n) => {
  if (n.tagName === 'A') { const h = n.getAttribute('href') ?? ''; if (!/^(https?:|mailto:|tel:|\/t\/|\/files\/)/i.test(h)) n.removeAttribute('href'); else if (/^https?:/i.test(h)) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); } }
  // Remote pictures would tell their host they opened the message; show them as links instead.
  if (n.tagName === 'IMG') { const s = n.getAttribute('src') ?? ''; if (!s.startsWith('/api/files/')) { const a = document.createElement('a'); if (/^https?:/i.test(s)) { a.href = s; a.target = '_blank'; a.rel = 'noopener noreferrer'; } a.textContent = n.getAttribute('alt') || 'Open picture'; n.replaceWith(a); } }
});
const clean = (h: string) => DOMPurify.sanitize(h, { FORBID_TAGS: ['style', 'form', 'iframe', 'button', 'textarea', 'select'], FORBID_ATTR: ['style', 'class', 'id'] }).replace(/<table>/g, '<div class="tbl"><table>').replace(/<\/table>/g, '</table></div>');

function Code({ text, lang, whole }: { text: string; lang: string; whole?: boolean }) {
  const [ok, setOk] = useState(false); const [wrap, setWrap] = useState(!!whole);
  const html = useMemo(() => (lang && hljs.getLanguage(lang) && text.length < 30_000 ? hljs.highlight(text, { language: lang }).value : text.replace(/&/g, '&amp;').replace(/</g, '&lt;')), [text, lang]);
  return <div className="code" data-wrap={wrap || undefined}><div><span>{lang || 'Text'}</span><span style={{ display: 'flex' }}><button className="ib" aria-label="Wrap lines" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={18} /></button><button className="ib" aria-label="Copy" onClick={async () => { if (await copy(text)) { setOk(true); setTimeout(() => setOk(false), 1500); } }}>{ok ? <Check size={18} /> : <Copy size={18} />}</button></span></div><pre><code dangerouslySetInnerHTML={{ __html: html }} /></pre></div>;
}
type Part = { k: 'html'; html: string } | { k: 'code'; text: string; lang: string };
/** Every tag but a line break is shown as the words it is made of, so none can fold away or swallow what follows. */
const shown = new Renderer(); shown.html = ({ text }) => text.trim().split(/(<br\s*\/?>)/i).map((s, i) => (i % 2 ? '<br>' : s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>'))).join('');
function split(src: string, strict?: boolean): Part[] {
  const toks = new Lexer({ gfm: true, breaks: true }).lex(src); const out: Part[] = []; let run: Token[] = [];
  const flush = () => { if (run.length) { out.push({ k: 'html', html: clean(new Parser({ gfm: true, breaks: true, ...(strict ? { renderer: shown } : {}) }).parse(run)) }); run = []; } };
  for (const t of toks) if (t.type === 'code') { flush(); out.push({ k: 'code', text: (t as Tokens.Code).text, lang: ((t as Tokens.Code).lang ?? '').split(/\s/)[0].toLowerCase() }); } else run.push(t);
  flush(); return out;
}
/** Marks which side of a wide table has more on it, and lets the keyboard reach the ones that slide. */
function Html({ html }: { html: string }) {
  const box = useRef<HTMLDivElement>(null); const at = useRef<number[]>([]); // where each table was slid to, for a reply that is still being written
  useLayoutEffect(() => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('.tbl') ?? [])]; if (!all.length) return;
    const look = (t: HTMLElement) => { const room = t.scrollWidth - t.clientWidth; const wide = room > 2; t.toggleAttribute('data-l', wide && t.scrollLeft > 4); t.toggleAttribute('data-r', wide && t.scrollLeft < room - 4); if (wide) { t.tabIndex = 0; t.setAttribute('role', 'region'); t.setAttribute('aria-label', 'Table, slides sideways'); } else for (const a of ['tabindex', 'role', 'aria-label']) t.removeAttribute(a); };
    all.forEach((t, i) => { if (at.current[i]) t.scrollLeft = at.current[i]; look(t); });
    const on = (e: Event) => { const t = e.currentTarget as HTMLElement; at.current[all.indexOf(t)] = t.scrollLeft; look(t); }; const size = new ResizeObserver((l) => l.forEach((x) => look(x.target as HTMLElement))); for (const t of all) { t.addEventListener('scroll', on, { passive: true }); size.observe(t); }
    return () => { size.disconnect(); for (const t of all) t.removeEventListener('scroll', on); };
  }, [html]);
  return <div ref={box} className="md" dangerouslySetInnerHTML={{ __html: html }} />;
}
/** `strict`: for anything others had a hand in or that they are asked to agree to. Nothing in it may be out of sight. */
export const Markdown = memo(function Markdown({ text, live, strict }: { text: string; live?: boolean; strict?: boolean }) {
  const parts = useMemo(() => { try { return split(text, strict); } catch { return [{ k: 'code', text, lang: '' } as Part]; } }, [text, strict]);
  return <div className="md">{parts.map((p, i) => {
    if (p.k === 'html') return <Html key={i} html={p.html} />;
    if (live && i === parts.length - 1) return <Code key={i} text={p.text} lang={p.lang} />;
    if (p.lang === 'mermaid') return <Mermaid key={i} code={p.text} />;
    if (p.lang === 'chart') { const c = parseChart(p.text); if (c) return <Chart key={i} spec={c} />; }
    return <Code key={i} text={p.text} lang={p.lang} whole={strict} />;
  })}</div>;
});
