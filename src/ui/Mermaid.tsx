import { useEffect, useId, useState } from 'react';
import { Bookmark, Check, Copy, Maximize2, Share } from 'lucide-react';
import type { MediaItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { full } from '../lib/time.ts';
import { copy, Sheet } from './kit.tsx';
import { Zoom } from './Zoom.tsx';
import { attempt, toast } from '../lib/store.ts';

let n = 0; let chain: Promise<unknown> = Promise.resolve();
/** Mermaid only knows plain colours. An element resolves light-dark() to the one in use, and a canvas turns that into a hex; tints are see-through, so each is laid on the paper colour first. */
function css(v: string) {
  const c = document.createElement('canvas').getContext('2d')!; const probe = document.body.appendChild(document.createElement('i'));
  for (const k of ['--surface', v]) { probe.style.color = `var(${k})`; c.fillStyle = getComputedStyle(probe).color; c.fillRect(0, 0, 1, 1); }
  probe.remove(); const [r, g, b] = c.getImageData(0, 0, 1, 1).data; return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}
/** On its own a drawing loses the page behind it, so its size and paper colour go into the file. */
export function standalone(svg: string, paper: string) {
  const [, w, h] = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg) ?? [];
  return svg.replace(/^<svg\b[^>]*>/, (t) => t.replace(/\s(?:width|height|style)="[^"]*"/g, '').replace(/>$/, `${w ? ` width="${Math.ceil(Number(w))}" height="${Math.ceil(Number(h))}"` : ''} style="background:${paper}">`));
}
export function Mermaid({ code }: { code: string }) {
  const [svg, setSvg] = useState(''); const [bad, setBad] = useState<string | null>(null); const [big, setBig] = useState(false); const [kept, setKept] = useState<'' | 'saving' | 'saved'>(''); const uid = useId();
  useEffect(() => {
    let on = true; setKept('');
    chain = chain.then(async () => {
      const { default: m } = await import('mermaid');
      // Diagram text comes from chat, so strict mode: no HTML labels, no click handlers.
      m.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: '-apple-system, system-ui, sans-serif', suppressErrorRendering: true, themeVariables: { fontSize: '16px', background: css('--surface'), primaryColor: css('--accent-soft'), primaryTextColor: css('--ink'), primaryBorderColor: css('--accent'), lineColor: css('--muted'), secondaryColor: css('--ask-soft'), tertiaryColor: css('--sunk'), textColor: css('--ink'), noteBkgColor: css('--ask-soft'), noteTextColor: css('--ink'), pie1: css('--accent'), pie2: css('--ask'), pie3: css('--good'), pie4: css('--bad'), pieTitleTextSize: '18px' } });
      const r = await m.render(`mmd${++n}`, code); if (on) { setSvg(r.svg); setBad(null); }
    }).catch((e) => { if (on) setBad(String(e?.message ?? 'This diagram has a mistake in it').split('\n')[0]); });
    return () => { on = false; };
  }, [code, uid]);
  const file = () => new File([standalone(svg, css('--surface'))], `Diagram ${full(Date.now()).replace(/:/g, '.')}.svg`, { type: 'image/svg+xml' });
  async function save() { setKept('saving'); const form = new FormData(); form.append('file', file()); const r = await attempt(api<MediaItem>('/api/files', { form }).then((m) => api(`/api/files/${m.fileId}/save`, { json: { saved: true } })), 'Saved in Files'); setKept(r ? 'saved' : ''); }
  async function share() { const f = file(); if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f] }).catch(() => {}); else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } }
  if (bad) return <div className="dia"><p className="sm muted" style={{ marginBottom: 8 }}>Could not draw this diagram. {bad}</p><pre className="sm" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{code}</pre></div>;
  return <figure className="dia">{svg ? <div className="view" role="img" aria-label="Diagram" dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="skel" style={{ height: 160 }} />}<footer><button className="ib" aria-label="Copy diagram text" onClick={async () => { if (await copy(code)) toast('Copied'); }}><Copy size={18} /></button><button className="ib" aria-label={kept === 'saved' ? 'Saved in Files' : 'Save to Files'} onClick={() => void save()} disabled={!svg || !!kept}>{kept === 'saved' ? <Check size={18} /> : <Bookmark size={18} />}</button><button className="ib" aria-label="Share diagram" onClick={share} disabled={!svg}><Share size={18} /></button><button className="ib" aria-label="Open larger" onClick={() => setBig(true)} disabled={!svg}><Maximize2 size={18} /></button></footer>{big && <Sheet title="Diagram" onClose={() => setBig(false)}><div className="big"><Zoom label="Diagram. Pinch or tap twice to zoom."><div dangerouslySetInnerHTML={{ __html: svg.replace(/max-width:\s*[\d.]+px;?/, '') }} /></Zoom></div><button className="btn" style={{ marginTop: 14 }} onClick={() => void save()} disabled={!!kept}>{kept === 'saved' ? <Check size={18} /> : <Bookmark size={18} />}{kept === 'saved' ? 'Saved in Files' : 'Save to Files'}</button></Sheet>}</figure>;
}
