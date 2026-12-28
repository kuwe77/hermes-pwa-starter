import { memo, useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronRight, CircleAlert, CircleHelp, Clock, CornerUpLeft, ExternalLink, Loader, Minus, X } from 'lucide-react';
import type { Card, CardAction } from '../../shared/types.ts';
import { verdict } from '../../shared/rules.ts';
import { api } from '../lib/api.ts';
import { link } from '../lib/router.ts';
import { attempt, putCard, toast, useApp } from '../lib/store.ts';
import { full, hourOf, when } from '../lib/time.ts';
import { Confirm, forgetSettled, forgetTyped, Sheet, useGrow, useNow, useTyped } from './kit.tsx';
import { Markdown } from './Markdown.tsx';
import { Media } from './Media.tsx';

export const SRC: Record<Card['source'], string> = { question: 'Hermes asks', approval: 'Needs your OK', cron: 'Scheduled run', event: 'Update', pa: 'PA', custom: 'Needs you' };

/** The card leaves the list once it is settled, so its outcome has to be said out loud. */
export const outcome = (c: Card): { text: string; bad: boolean } | null => (c.state === 'unknown' ? { text: c.result || 'Not confirmed. Check before trying again.', bad: true } : c.state === 'done' ? { text: c.result || 'Done', bad: false } : c.result && (c.state === 'closed' || c.state === 'info' || c.state === 'late') ? { text: c.result, bad: false } : null);
const putAway = (card: Card, said?: string) => void attempt(api<Card>(`/api/cards/${encodeURIComponent(card.id)}/dismiss`, { method: 'POST' }), said).then((c) => { if (c) { putCard(c); forgetTyped(`card:${card.id}`); } });
/** When to ask again, or not at all. */
export function Snooze({ card, onClose }: { card: Card; onClose: () => void }) {
  const later = (ms: number) => { onClose(); void attempt(api(`/api/cards/${encodeURIComponent(card.id)}/snooze`, { json: { until: Date.now() + ms } }), 'Hermes will ask again later'); };
  return <Sheet title={card.source === 'event' ? 'Remind me again' : 'Ask me again'} onClose={onClose}><div style={{ display: 'grid', gap: 8 }}>{([['In 30 minutes', 18e5], ['In 2 hours', 72e5], ['Tomorrow morning', hourOf(9, 1) - Date.now()]] as const).map(([l, ms]) => <button key={l} className="btn" onClick={() => later(ms)}>{l}</button>)}<button className="btn" data-v="danger" style={{ marginTop: 12 }} onClick={() => { onClose(); putAway(card, 'Put away. Nothing was sent.'); }}>Put away without answering</button></div></Sheet>;
}
/** `skip` keeps this card's main answer and a way past it at the bottom of the screen, under their thumb. */
export const CardView = memo(function CardView({ card, showTopic, skip, onReply }: { card: Card; showTopic?: boolean; skip?: () => void; onReply?: (id: string) => void }) {
  const topic = useApp((s) => (showTopic && card.topicId ? s.topics?.find((t) => t.id === card.topicId) : undefined));
  const [ask, setAsk] = useState<{ text: string; yes: string; danger: boolean; run: () => void } | null>(null);
  const [picked, setPicked] = useState<string[]>([]); const [variant, setVariant] = useState(card.variants?.[0]?.id ?? ''); const [text, setText] = useTyped(`card:${card.id}`, card.note?.text ?? ''); const reply = useRef<HTMLTextAreaElement>(null); useGrow(reply, text); const [more, setMore] = useState(false); const [snooze, setSnooze] = useState(false); const [sending, setSending] = useState(false);
  const live = card.state === 'open' || card.state === 'late' || card.state === 'failed'; const open = card.needsYou && live;
  const now = useNow(1000, card.state === 'open' && !!card.liveUntil); const left = card.liveUntil ? Math.max(0, Math.round((card.liveUntil - now) / 1000)) : null;
  async function press(actionId: string, input: { text?: string; optionIds?: string[] } = {}) {
    setSending(true); putCard({ ...card, state: 'working', result: null });
    const r = await attempt(api<Card>(`/api/cards/${encodeURIComponent(card.id)}/press`, { json: { actionId, ...input } })); setSending(false);
    if (r) { putCard(r); const o = outcome(r); if (o) toast(o.text, o.bad); if (r.state !== 'failed' && r.state !== 'unknown' && actionId !== card.edit?.actionId) forgetTyped(`card:${card.id}`); } else { const c = await api<Card>(`/api/cards/${encodeURIComponent(card.id)}`).catch(() => card); putCard(c); forgetSettled(c); }
    return !!r && r.state !== 'failed';
  }
  const [picking, setPicking] = useState<CardAction | null>(null); const [editing, setEditing] = useState(false);
  // What they typed goes along with the button it belongs to, and that button then says what really happens.
  const note = live ? card.note : undefined; const extra = note ? text.trim() : ''; const named = (a: CardAction) => (extra && a.id === note!.actionId && note!.label) || a.label;
  const act = (a: CardAction, input?: { text?: string }) => { if (a.pick) return setPicking(a); const mine = !!extra && a.id === note!.actionId; const run = () => void press(a.id, mine ? { text: extra } : input); const confirm = (mine && note!.confirm) || a.confirm; confirm ? setAsk({ text: confirm, yes: named(a), danger: a.style === 'danger', run }) : run(); };
  const shut = () => putAway(card);
  const body = card.variants?.find((v) => v.id === variant) ?? card.variants?.[0]; const long = card.body.length > 620 && card.source !== 'approval' && card.source !== 'pa'; // a command, and what a yes would do, are always on show in full
  // Each draft shows only its own buttons; anything that is not tied to a draft always shows.
  const main = card.actions.find((a) => a.id === body?.actionId); const ids = card.variants?.map((v) => v.id) ?? [];
  const rest = card.actions.filter((a) => { const of = ids.find((v) => a.id.endsWith(`:${v}`)); return !card.variants?.some((v) => v.actionId === a.id) && (!of || of === body?.id); });
  const stack = rest.length > 3 || rest.some((a) => a.label.length > 22);
  const end = verdict(card); const over = !end && (card.state === 'done' || card.state === 'closed'); // over, without a yes or a no from them
  const Tone = end === 'no' ? X : end ? Check : over ? Minus : card.state === 'unknown' ? CircleHelp : card.state === 'failed' ? CircleAlert : card.state === 'late' ? Clock : Check;
  const go = live && body?.actionId ? <button className="btn" data-goes={(note && body.actionId === note.actionId) || undefined} data-v={open ? 'ask' : 'primary'} disabled={sending} onClick={() => act(main ?? { id: body.actionId!, label: `Use ${body.label}`, style: 'primary', kind: 'press' })}>{main ? named(main) : `Use ${body.label}`}</button> : null;
  const box = note && <Note key="note" note={note} text={text} set={setText} />;
  return <article className="card" id={`card-${card.id}`} tabIndex={-1} data-open={open || undefined} data-s={card.state} data-end={end ?? undefined} aria-label={card.title}>
    <header><b style={{ fontWeight: 640, whiteSpace: 'nowrap', flex: 'none' }}>{card.test ? 'Test' : card.label ?? SRC[card.source]}</b>{topic && <a className="clip" {...link(`/t/${encodeURIComponent(topic.id)}`)}>{topic.name}</a>}<time dateTime={new Date(card.createdAt).toISOString()}>{when(card.createdAt)}</time>{onReply && <button className="ib" aria-label="Reply to this" onClick={() => onReply(card.id)}><CornerUpLeft size={18} /></button>}</header>
    <h3>{card.title}</h3>
    {card.media.length > 0 && <Media items={card.media} />}
    {card.body && <div className={long && !more ? 'clampy' : undefined}><Markdown text={card.body} strict /></div>}
    {long && <button className="btn" data-v="quiet" data-s="sm" style={{ justifySelf: 'start', marginLeft: -14 }} onClick={() => setMore(!more)}>{more ? 'Show less' : 'Read all'}</button>}
    {card.variants && card.variants.length > 0 && <>{card.variants.length > 1 && <div className="seg" role="group" aria-label="Drafts">{card.variants.map((v) => <button key={v.id} aria-pressed={v.id === body?.id} onClick={() => setVariant(v.id)}>{v.label}</button>)}</div>}{body && <section className="draft" aria-label={body.label}><b>{card.variants.length > 1 ? 'Goes out as' : body.label}</b><Markdown text={body.body} strict /></section>}{note && note.actionId === body?.actionId && box}{!skip && go}</>}
    {card.poll && <div role={card.poll.multi ? 'group' : 'radiogroup'} aria-label={card.poll.question}>{card.poll.question !== card.title && <p style={{ fontWeight: 620, marginBottom: 4 }}>{card.poll.question}</p>}{card.poll.options.map((o) => { const on = live ? picked.includes(o.id) : !!card.poll!.vote?.includes(o.id); return <button key={o.id} className="pollrow" role={card.poll!.multi ? 'checkbox' : 'radio'} aria-checked={on} disabled={!live} onClick={() => setPicked((p) => (!card.poll!.multi || o.exclusive ? (on ? [] : [o.id]) : on ? p.filter((x) => x !== o.id) : [...p.filter((x) => !card.poll!.options.find((q) => q.id === x)?.exclusive), o.id]))}><span className="tick" data-m={card.poll!.multi || undefined}><Check size={16} strokeWidth={3} /></span><span style={{ flex: 1 }}>{o.label}{o.detail && <span className="sm muted" style={{ display: 'block' }}>{o.detail}</span>}</span></button>; })}{live && <button className="btn" data-v="ask" style={{ width: '100%', marginTop: 10 }} disabled={!picked.length || sending} onClick={() => press('vote', { optionIds: picked })}>{picked.length > 1 ? `Send ${picked.length} answers` : 'Send answer'}</button>}</div>}
    {note && note.actionId !== body?.actionId && box}
    {live && (rest.length > 0 || card.edit) && <div className="acts" data-stack={stack || undefined}>{card.edit && <button className="btn" disabled={sending} onClick={() => setEditing(true)}>Edit</button>}{rest.map((a, i) => a.kind === 'url' ? (a.url?.startsWith('/') ? <a key={a.id} className="btn" {...link(a.url)}>{a.label}</a> : <a key={a.id} className="btn" href={a.url} target="_blank" rel="noopener noreferrer">{a.label}<ExternalLink size={16} /></a>) : <button key={a.id} className="btn" data-v={a.style === 'danger' ? 'danger' : a.style === 'primary' && open ? 'ask' : a.style === 'primary' ? 'primary' : undefined} disabled={sending} onClick={() => act(a)} data-i={i} data-goes={(note && a.id === note.actionId) || undefined}>{named(a)}</button>)}</div>}
    {picking && <Sheet title={picking.pick!.title} onClose={() => setPicking(null)}><div className="list">{picking.pick!.options.map((o) => <button key={o.id} className="row" onClick={() => { setPicking(null); void press(picking.id, { optionIds: [o.id] }); }}><span className="mid"><b>{o.label}</b>{o.detail && <span className="sm muted">{o.detail}</span>}</span><ChevronRight size={18} className="muted" /></button>)}</div></Sheet>}
    {editing && card.edit && <Rewrite card={card} send={main ? named(main) : 'Send it'} save={(t) => press(card.edit!.actionId, { text: t })} onClose={() => setEditing(false)} />}
    {live && card.reply && <form className="replybox" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; const a = card.actions.find((x) => x.id === card.reply!.actionId); act({ id: card.reply!.actionId, label: card.reply!.sends ? 'Send it' : 'Save', style: 'primary', kind: 'reply', confirm: a?.confirm }, { text: text.trim() }); }}><textarea ref={reply} className="field" rows={1} style={{ fieldSizing: 'content' } as object} aria-label={card.reply.placeholder} placeholder={card.reply.placeholder} value={text} onChange={(e) => setText(e.target.value)} /><button className="send" aria-label="Send answer" disabled={!text.trim() || sending}><ArrowUp size={22} /></button></form>}
    {card.state === 'working' && <p className="result"><Loader size={18} />{card.result ?? 'Working on it'}</p>}
    {card.result && card.state !== 'working' && <p className="result" data-c={card.state === 'failed' ? 'bad' : card.state === 'unknown' ? 'warn' : over ? 'off' : undefined}><Tone size={18} />{card.result}</p>}
    {card.state === 'unknown' && card.needsYou && <button className="btn" style={{ justifySelf: 'start' }} onClick={() => shut()}>I checked it</button>}
    {card.link && <a className="sm" href={card.link.url} target="_blank" rel="noopener noreferrer">{card.link.label}</a>}
    {open && <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '-4px -14px -8px 0' }}><span className="sm muted" style={{ flex: 1 }} data-num>{card.state === 'late' && (card.source === 'question' || card.source === 'approval') ? 'Hermes stopped waiting. Your answer goes in as a new message.' : left ? `Hermes is waiting, ${left}s` : ''}</span><button className="btn" data-v="quiet" data-s="sm" onClick={() => setSnooze(true)}>Later</button>{card.actions.every((a) => a.kind === 'url') && !card.reply && !card.poll && !card.variants?.length && <button className="btn" data-v="quiet" data-s="sm" onClick={() => shut()}>Done</button>}</div>}
    {skip && <div className="dock"><button className="btn" disabled={sending || card.state === 'working'} onClick={skip}>Skip</button>{go}</div>}
    {ask && <Confirm text={ask.text} yes={ask.yes} danger={ask.danger} onYes={ask.run} onClose={() => setAsk(null)} />}
    {snooze && <Snooze card={card} onClose={() => setSnooze(false)} />}
    {card.snoozedUntil && card.snoozedUntil > Date.now() ? <p className="sm muted">Asking again {full(card.snoozedUntil)}</p> : null}
  </article>;
});
/** A line of their own for the button under it. While the keyboard is up that button stays in view. */
function Note({ note, text, set }: { note: NonNullable<Card['note']>; text: string; set: (t: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null); useGrow(box, text); const [on, setOn] = useState(false);
  useEffect(() => { if (!on) return; let t = 0; const near = () => { clearTimeout(t); t = window.setTimeout(() => box.current?.closest('.card')?.querySelector('[data-goes]')?.scrollIntoView({ block: 'nearest' }), 60); }; near(); const v = window.visualViewport; v?.addEventListener('resize', near); return () => { clearTimeout(t); v?.removeEventListener('resize', near); }; }, [on, text]);
  return <textarea ref={box} className="field note" rows={1} maxLength={2000} aria-label={note.placeholder} placeholder={note.placeholder} value={text} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onChange={(e) => set(e.target.value)} />;
}
/** Their wording stays on this phone until the computer has it, so a lost connection or a slip of the thumb costs nothing. */
function Rewrite({ card, send, save, onClose }: { card: Card; send: string; save: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [kept, keep] = useTyped(`edit:${card.id}`, ''); const now = card.edit!.text; const id = card.edit!.actionId; const [from, setFrom] = useState(now); const [read, setRead] = useState(id); const text = kept || from; const [blank, setBlank] = useState(false);
  const go = () => { const t = text.trim(); if (from !== now || read !== id) { setFrom(now); setRead(id); return toast('Hermes changed this meanwhile. Look at it first, then save yours again.', true); } onClose(); if (t === now) return keep(''); void save(t).then((ok) => { if (ok) keep(''); }); };
  return <Sheet title="Change the words" onClose={onClose}><form style={{ display: 'grid', gap: 14 }} onSubmit={(e) => { e.preventDefault(); go(); }}><label className="f">{card.variants?.[0]?.label ?? 'Draft'}<textarea className="field" rows={9} style={{ resize: 'vertical' }} maxLength={2700} value={blank ? '' : text} onChange={(e) => { setBlank(!e.target.value); keep(e.target.value); }} /></label><button className="btn" data-v="primary" disabled={blank || !text.trim()}>Save</button><p className="sm muted">Saving sends nothing. You press {send} after.</p></form></Sheet>;
}
