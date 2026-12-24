export class ApiFail extends Error { code: string; status: number; constructor(m: string, code: string, status: number) { super(m); this.code = code; this.status = status; } }
let onSignedOut = () => {};
export const whenSignedOut = (fn: () => void) => { onSignedOut = fn; };
export async function api<T = any>(path: string, opt: { method?: string; json?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method: opt.method ?? (opt.json !== undefined || opt.form ? 'POST' : 'GET'), body: opt.form ?? (opt.json !== undefined ? JSON.stringify(opt.json) : undefined), headers: opt.json !== undefined ? { 'content-type': 'application/json' } : undefined, signal: opt.signal, credentials: 'same-origin' });
  } catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new ApiFail('Cannot reach your computer. Check Tailscale is on.', 'offline', 0); }
  // A reply cut off half way is not an empty reply: pages would draw nothing from it.
  let data: any = null; try { data = await r.json(); } catch (e) { if ((e as Error).name === 'AbortError') throw e; if (r.ok && r.status !== 204) throw new ApiFail('Your computer was cut off while answering. Try again.', 'offline', 0); }
  if (!r.ok) { if (r.status === 401) onSignedOut(); throw new ApiFail(data?.error ?? 'That did not work', data?.code ?? 'error', r.status); }
  return data as T;
}
