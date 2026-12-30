import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { LinkState } from '../../shared/types.ts';
import { ticket } from './control.ts';

export class RpcError extends Error {
  code: number; reason: string; data: any;
  constructor(e: any) { super(e?.message || 'rpc error'); this.code = e?.code ?? 0; this.reason = e?.data?.reason || e?.message || ''; this.data = e?.data; }
}
/** Hermes learned to hand out session tickets in 0.22.1. One from before that says it does not know the word. */
const tooOld = (e: unknown) => /^unknown verb: .session-ticket./.test((e as Error)?.message ?? '');
export interface GwEvent { type: string; session_id: string; payload: any; seq?: number; execution_generation?: number; admission_id?: string }

/** One socket to the Hermes gateway, for the main bot or for the one named. Emits `event`, `request`, `up`, `down`. */
export class GatewayLink extends EventEmitter {
  state: LinkState = 'connecting';
  private ws: WebSocket | null = null;
  private n = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; t: NodeJS.Timeout }>();
  private retry = 0;
  private stopped = false;
  readonly bot?: string; readonly every: boolean;
  /** `every`: the line groups use. It may speak for all the bots, and it takes no requests: those stay with the main one. */
  constructor(bot?: string, every = false) { super(); this.bot = bot; this.every = every; }

  start() { this.stopped = false; void this.dial(); }
  stop() { this.stopped = true; this.ws?.close(); }

  private set(state: LinkState) { if (this.state !== state) { this.state = state; this.emit('state', state); } }

  private async dial() {
    if (this.stopped) return;
    try {
      const t = await ticket(this.bot, this.every);
      const ws = new WebSocket(t.url, t.protocols);
      this.ws = ws;
      // A socket given up on can still speak or close much later; only the current one counts.
      ws.onmessage = (m) => { if (this.ws === ws) this.frame(String(m.data)); };
      ws.onclose = () => { if (this.ws === ws) this.dropped(); };
      ws.onerror = () => {};
      await new Promise<void>((ok, no) => { ws.onopen = () => ok(); setTimeout(() => no(new Error('open timeout')), 10_000).unref(); ws.addEventListener('close', () => no(new Error('closed'))); });
      if (!this.every) await this.rpc('client.capabilities', { server_requests: true });
      this.retry = 0;
      this.set('live');
      this.emit('up');
    } catch (e) {
      const ws = this.ws; this.dropped(tooOld(e)); this.emit('fault', e);
      try { ws?.close(); } catch {}
    }
  }
  private redial: NodeJS.Timeout | null = null;
  private dropped(old = false) {
    for (const w of this.waiting.values()) { clearTimeout(w.t); w.no(new Error('Hermes disconnected. The result is unknown.')); }
    this.waiting.clear();
    this.ws = null;
    if (this.stopped || this.redial) return;
    this.set(old ? 'old' : this.retry < 2 ? 'connecting' : 'down');
    this.emit('down');
    const wait = Math.min(15_000, 500 * 2 ** this.retry++);
    this.redial = setTimeout(() => { this.redial = null; void this.dial(); }, wait);
  }
  private frame(raw: string) {
    let f: any;
    try { f = JSON.parse(raw); } catch { return; }
    if (f.id != null && !f.method) {
      const w = this.waiting.get(f.id);
      if (!w) return;
      this.waiting.delete(f.id);
      clearTimeout(w.t);
      f.error ? w.no(new RpcError(f.error)) : w.ok(f.result);
    } else if (f.method === 'event') this.emit('event', f.params as GwEvent);
    else if (f.method) this.emit('request', f);
  }
  /** Resolves once the line is open, or says that it is not. */
  ready(ms = 20_000): Promise<void> {
    if (this.state === 'live') return Promise.resolve();
    return new Promise((ok, no) => { const up = () => { clearTimeout(t); ok(); }; const t = setTimeout(() => { this.off('up', up); no(new Error('Hermes is not reachable right now')); }, ms); this.once('up', up); });
  }
  /** Hermes asked this app for something (a `request`). Only a refusal is ever sent back: there is nothing here to answer with. */
  decline(id: string, message: string) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message } })); }
  rpc<T = any>(method: string, params: Record<string, unknown> = {}, timeout = 30_000): Promise<T> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Hermes is not reachable right now'));
    const id = ++this.n;
    return new Promise((ok, no) => {
      const t = setTimeout(() => { this.waiting.delete(id); no(new Error('Hermes took too long to answer')); }, timeout);
      this.waiting.set(id, { ok, no, t });
      ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
    });
  }
}

/** Changes something about a whole chat, in the place the chat is now. */
export async function changer(line: Pick<GatewayLink, 'rpc'>, sessionId: string) {
  const at = await line.rpc<any>('session.resume', { session_id: sessionId, omit_messages: true }); let fence = { revision: at.revision, generation: at.execution_generation };
  const send = async (operation: string, payload: object, again = true): Promise<any> => {
    try { return await line.rpc<any>('session.mutate', { session_id: at.session_id ?? sessionId, request_id: randomUUID(), expected_revision: fence.revision, expected_generation: fence.generation, operation, payload }); }
    // Someone else changed the chat in between. Hermes refused before doing anything, so one fresh try is safe.
    catch (e: any) { if (!again || !['revision_conflict', 'stale_generation'].includes(e?.reason) || e.data?.revision == null) throw e; fence = { revision: e.data.revision, generation: e.data.execution_generation ?? fence.generation }; return send(operation, payload, false); }
  };
  return send;
}
