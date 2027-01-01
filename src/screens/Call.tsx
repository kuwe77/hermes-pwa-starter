import { whoIn } from '../lib/chats.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, MessageSquareText, Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';
import { api } from '../lib/api.ts';
import { usePart } from '../lib/design.ts';
import { back, go, under, useCardParam } from '../lib/router.ts';
import { loadTurn, onLive, useApp, toast } from '../lib/store.ts';
import { took } from '../lib/time.ts';
import { dial, errands, hangUp, micError, mute, newTalk, stayAwake, talking, type Errand, type Said } from '../lib/voice.ts';
import { useNow } from '../ui/kit.tsx';
import { Scene } from '../ui/Scene.tsx';
import { CardView } from '../ui/CardView.tsx';

const LIMIT = 20 * 60_000;

/** UTF-8 safe chunks: the live model accepts at most 500 bytes per append. */
export function chunks(text: string, max = 480): string[] { const enc = new TextEncoder(); const out: string[] = []; let cur = ''; for (const w of text.split(/(?<=\s)/)) { if (enc.encode(cur + w).length > max && cur) { out.push(cur); cur = ''; } if (enc.encode(w).length > max) { for (const ch of w) { if (enc.encode(cur + ch).length > max) { out.push(cur); cur = ''; } cur += ch; } } else cur += w; } if (cur.trim()) out.push(cur); return out; }
const plain = (s: string) => s.replace(/```[\s\S]*?```/g, ' (details are in the chat) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, 'a link').replace(/[*_#`>|]+/g, '').replace(/\s+/g, ' ').trim();

export function Call({ id }: { id: string }) {
  const topic = useApp((s) => s.topics?.find((t) => t.id === id)); const pulse = useApp((s) => s.pulses[id] ?? 0); const turn = useApp((s) => s.turns[id]?.state ?? 'idle'); const step = useApp((s) => s.turns[id]?.steps.at(-1)?.label);
  const want = useCardParam(); const card = useApp((s) => s.open?.find((c) => c.id === want) ?? s.open?.find((c) => c.topicId === id && c.state === 'open' && (c.source === 'question' || c.source === 'approval')));
  const Talk = usePart('Talk'); const [phase, setPhase] = useState<'ready' | 'joining' | 'live' | 'ended'>('ready'); const [err, setErr] = useState(''); const [said, setSaid] = useState<Said[]>([]); const [muted, setMuted] = useState(false); const [asked, setAsked] = useState(0); const [at, setAt] = useState(0); const now = useNow(1000, phase === 'live');
  const talk = useRef(newTalk(id)); const audio = useRef<HTMLAudioElement>(null); const jobs = useRef(errands()); const end = useRef<HTMLDivElement>(null);
  const level = useCallback(() => Math.max(0, ...talk.current.meters.map((x) => x.level())), []);
  useEffect(() => { talk.current.said = said; end.current?.scrollIntoView({ block: 'end' }); }, [said, card?.id]);
  const ga = useRef(false);
  const say = (item: string, text: string, speak: boolean) => { const d = talk.current.dc; if (d?.readyState !== 'open') return; for (const c of chunks(text)) d.send(JSON.stringify(ga.current ? { type: speak ? 'session.instructions.append' : 'session.commentary.append', content: speak ? `Tell them: ${c}` : c, delegation_id: item, event_id: crypto.randomUUID() } : { type: 'delegation.context.append', delegation_item_id: item, channel: speak ? 'speakable' : 'commentary', content: [{ type: 'input_text', text: c }] })); };
  const hang = useCallback((note = '') => { hangUp(talk.current); talking.topic = ''; jobs.current.rest(); setPhase((p) => (p === 'ready' ? p : 'ended')); if (note) setErr(note); }, []);
  useEffect(() => { const bye = () => hang(); addEventListener('pagehide', bye); return () => { removeEventListener('pagehide', bye); hang(); }; }, [hang]);
  useEffect(() => { void loadTurn(id); }, [id]);
  // The server holds reply alerts back while a call is up, so it needs to know this one still is.
  useEffect(() => { if (phase !== 'live') return; const beat = () => { const callId = talk.current.callId; if (callId) void api('/api/voice/alive', { json: { callId } }).catch(() => {}); }; beat(); const t = setInterval(beat, 20_000); const seen = () => { if (document.visibilityState === 'visible') { beat(); void stayAwake(talk.current); } }; document.addEventListener('visibilitychange', seen); return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); }; }, [phase]);
  useEffect(() => { if (phase !== 'live') return; const t = setTimeout(() => hang('Calls stop at 20 minutes. Call again to go on.'), LIMIT); return () => clearTimeout(t); }, [phase, hang]);
  // Hermes' real answer comes back through the topic, so the call and the chat can never disagree.
  const latest = () => api(`/api/topics/${encodeURIComponent(id)}/timeline?limit=6`).then((p) => String([...p.items].reverse().find((i: any) => i.type === 'message' && i.message.role === 'assistant')?.message.text ?? '')).catch(() => '');
  const told = useRef(''); const tell = async (e: Errand, words: string) => { const text = plain(words) || plain(await latest()); if (text && text === told.current) return say(e.item, 'That one was answered in the same reply.', true); told.current = text; say(e.item, text ? `Finished. Result: ${text.slice(0, 2400)}` : 'It finished. Details are in the chat.', true); };
  useEffect(() => onLive((e) => {
    const q = jobs.current; const now = q.now();
    if (e.type === 'step' && e.topicId === id && now && e.step.ms === null && e.step.label !== now.note) { now.note = e.step.label; say(now.item, `Progress: ${e.step.label}`, false); }
    if (e.type === 'card' && q.first() && e.card.topicId === id && e.card.state === 'open' && (e.card.source === 'question' || e.card.source === 'approval')) say(q.first()!.item, `Hermes needs an answer before continuing: ${plain(e.card.title)}. ${e.card.actions.length ? `Choices: ${e.card.actions.map((a) => a.label).join(', ')}. ` : ''}Ask them to answer on screen.`, true);
    // Heard before the store clears it, so this is still the finished turn's own answer and not the next one's.
    if (e.type === 'turn' && e.turn.topicId === id && e.turn.state === 'idle') { const was = useApp.getState().turns[id]; if (was && was.state !== 'idle') { const done = q.finished(); if (done) void tell(done, was.draft); } }
  }), [id]);
  // Two requests can be answered in one reply, or an ending can be missed while the phone was asleep.
  useEffect(() => { if (phase !== 'live' || turn !== 'idle' || !asked) return; const t = setInterval(() => { if (!jobs.current.waiting()) return; const [one, ...more] = jobs.current.rest(); void tell(one, ''); for (const x of more) say(x.item, 'That one was answered in the same reply.', false); }, 8000); return () => clearInterval(t); }, [phase, turn, asked]);
  /** Fragments carry their own leading spaces, so they are joined as they come. */
  const add = (item: string, role: 'you' | 'assistant', text: string) => { if (!text) return; setSaid((s) => { const k = `${role}:${item}`; const i = s.findIndex((x) => x.id === k); if (i < 0) return [...s, { id: k, role, text: text.trimStart() }]; const n = [...s]; n[i] = { ...n[i], text: `${n[i].text}${text}`.replace(/\s+/g, ' ').replace(/ ([.,!?])/g, '$1').replace(/(\w) -(?=\w)/g, '$1-') }; return n; }); };
  const seen = useRef(new Set<string>()); const n = useRef(0); const side = useRef('');
  /** A new speaker starts a new line; fragments from the same speaker join it. */
  const hear = (role: 'you' | 'assistant', text: string) => { if (side.current !== role) { side.current = role; n.current++; } add(String(n.current), role, text); };
  async function delegate(did: string, words: string) {
    if (!did || seen.current.has(did)) return; seen.current.add(did); const text = words.replace(/ +(?=[,.!?])/g, '').trim() || talk.current.said.filter((x) => x.role === 'you').at(-1)?.text.trim() || '';
    if (!text) { say(did, 'Nothing was heard clearly. Ask them to repeat it.', true); return; }
    const e = jobs.current.add(did);
    try { const r = await api<{ busy: boolean }>('/api/voice/delegate', { json: { callId: talk.current.callId, topicId: id, itemId: did, text, context: talk.current.said.slice(-12).map((x) => `${x.role === 'you' ? 'User' : 'Voice'}: ${x.text}`).join('\n').slice(-5800) } }); jobs.current.sent(e, r.busy); setAsked((x) => x + 1); say(did, r.busy ? 'Sent to Hermes. It starts after what is running now.' : 'Sent to Hermes. Working on it now.', false); }
    catch (x) { jobs.current.drop(e); say(did, `That could not be sent: ${(x as Error).message}`, true); }
  }
  async function onMsg(raw: string) {
    let e: any; try { e = JSON.parse(raw); } catch { return; } const t = String(e.type ?? '');
    if (/^session\.(input_transcript|output_transcript|delegation)\./.test(t)) ga.current = true;
    switch (t) {
      case 'input_transcript.added': hear('you', e.item?.text ?? ''); break; case 'output_transcript.added': hear('assistant', e.item?.text ?? ''); break;
      case 'session.input_transcript.delta': hear('you', e.delta ?? e.text ?? ''); break; case 'session.output_transcript.delta': hear('assistant', e.delta ?? e.text ?? ''); break;
      case 'turn.done': if (/[.!?]\s*$/.test(talk.current.said.at(-1)?.text ?? '')) side.current = ''; break;
      case 'delegation.created': await delegate(e.item?.id, (e.item?.content ?? []).map((c: any) => c.text ?? '').join(' ')); break;
      case 'session.delegation.created': await delegate(e.delegation?.id ?? e.delegation_id ?? e.id, ''); break;
      case 'session.usage.updated': if (e.usage_limit?.status === 'approaching') setErr('Close to your voice limit for now'); break;
      case 'session.closed': hang(e.reason ? `Call ended: ${e.reason}` : ''); break;
      case 'error': setErr(e.error?.message ?? 'The call hit a problem'); break; default: break;
    }
  }
  async function start() {
    // A new call keeps the mute they can see on the button.
    const t = newTalk(id); t.muted = muted; talk.current = t; talking.topic = id; jobs.current = errands(); seen.current.clear(); told.current = ''; side.current = ''; ga.current = false; setErr(''); setSaid([]); setPhase('joining');
    try {
      const r = await dial(t, {
        track: (s) => { const a = audio.current!; a.srcObject = s; void a.play().catch(() => setErr('Tap the speaker to hear Hermes')); },
        state: (s) => { if (s === 'connected') { t.began ||= Date.now(); setAt(t.began); setPhase('live'); } else if (s === 'failed') hang('The call dropped. Check your connection and call again.'); },
        message: (raw) => void onMsg(raw), missed: (name, now) => toast(`${name} did not open. This is ${now || 'another microphone'}.`, true),
      });
      if (!r) return; ga.current = r.dialect === 'ga';
      if (r.briefing) { const d = t.dc!; const brief = () => { for (const c of chunks(r.briefing!)) d.send(JSON.stringify({ type: 'session.instructions.append', content: c, event_id: crypto.randomUUID() })); }; d.readyState === 'open' ? brief() : d.addEventListener('open', brief, { once: true }); }
      await stayAwake(t);
    } catch (e) { if (!t.over) hang(micError(e)); }
  }
  // Until someone speaks the light has the screen to itself. Then it moves up and leaves room for the words.
  const busy = said.length > 0 || !!card;
  return <section className="call" aria-label={`Call with ${whoIn(topic)}`}>{Talk ? <Talk level={phase === 'live' ? level : undefined} small={busy} beat={pulse} state={turn} /> : <Scene view="call" level={phase === 'live' ? level : undefined} small={busy} beat={pulse} />}<audio ref={audio} autoPlay playsInline /><div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--on-sky-soft)' }}>{phase !== 'live' && phase !== 'joining' && <button className="ib" aria-label="Close" onClick={() => back(`/t/${encodeURIComponent(id)}`)}><ChevronLeft size={26} /></button>}{id === 'dm' ? '' : topic?.name ?? ''}</span><button className="ib" aria-label="Open the chat" onClick={() => { hang(); const to = `/t/${encodeURIComponent(id)}`; /* They called from that chat, so it is still there, right under the call. */ under() === to ? back() : go(to, true); }}><MessageSquareText size={23} /></button></div>
    <div className="talk"><div className="who" data-small={busy || undefined}><h1>{phase === 'live' ? took(now - at) : whoIn(topic)}</h1><p role="status">{phase === 'joining' ? 'Connecting' : phase === 'live' ? (turn === 'waiting' ? 'Answer on screen first' : turn !== 'idle' ? step ?? 'Working on it' : 'Listening') : phase === 'ended' ? 'Call ended' : 'Uses your ChatGPT plan'}</p>{err && <p style={{ marginTop: 10, fontWeight: 600 }}>{err}</p>}</div><div className="says" aria-live="polite">{said.map((s) => <p key={s.id} data-r={s.role}>{s.text}</p>)}{card && <div style={{ color: 'var(--ink)', margin: '10px 0' }}><CardView card={card} /></div>}<div ref={end} /></div></div>
    <div className="keys">{phase === 'live' || phase === 'joining' ? <><button className="key" aria-label="Mute" aria-pressed={muted} onClick={() => { mute(talk.current, !muted); setMuted(!muted); }}>{muted ? <MicOff size={26} /> : <Mic size={26} />}</button><button className="key end" aria-label="End call" onClick={() => hang()}><PhoneOff size={27} /></button><button className="key" aria-label="Play sound" onClick={() => void audio.current?.play()}><Volume2 size={26} /></button></> : <><button className="btn" data-v="light" style={{ minHeight: 56, padding: '0 26px' }} onClick={() => void start()}>{phase === 'ended' ? 'Call again' : 'Start call'}</button></>}</div></section>;
}
