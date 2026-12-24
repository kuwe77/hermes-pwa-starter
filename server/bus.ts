import type { LiveEvent } from '../shared/types.ts';
import type { Bus } from './ctx.ts';

/** Live events with a short replay window, so a phone waking from sleep catches up without a reload. */
export function createBus(keep = 800): Bus {
  let seq = Date.now();
  const ring: { seq: number; event: LiveEvent }[] = [];
  const subs = new Set<(e: LiveEvent, seq: number) => void>();
  return {
    get seq() { return seq; },
    emit(event) {
      seq += 1;
      ring.push({ seq, event });
      if (ring.length > keep) ring.shift();
      for (const fn of subs) { try { fn(event, seq); } catch (err) { console.error('[bus]', err); } }
    },
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    since(from) {
      if (from === seq) return [];
      if (!ring.length || from < ring[0].seq - 1 || from > seq) return null;
      return ring.filter((r) => r.seq > from);
    },
  };
}
