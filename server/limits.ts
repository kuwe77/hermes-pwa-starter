import type { Hono } from 'hono';
import path from 'node:path';
import { LOOK, type Limit, type Limits, type LimitWindow } from '../shared/limits.ts';
import { HERMES_HOME } from './config.ts';
import type { Ctx, Env } from './ctx.ts';
import { hermesPython, runPython } from './voice.ts';

const AGAIN = 30_000; const MONEY = 10 * 60_000; const OLD = 60 * 60_000;
/** Hermes answers with what it has and looks up the rest behind it. This is long enough for that. */
const SETTLE = 5_000;
/** Paid in advance. Hermes shows no windows for these, so they are asked what is left. */
const PREPAID = ['deepseek', 'openrouter'];
const BRANDS: [RegExp, string, string][] = [[/^(anthropic|claude)/, 'claude', 'Claude'], [/^openai-codex/, 'chatgpt', 'ChatGPT'], [/^deepseek/, 'deepseek', 'DeepSeek'], [/^openrouter/, 'openrouter', 'OpenRouter']];
type Money = NonNullable<Limit['money']>;
interface Row { slug: string; id: string; name: string; windows: LimitWindow[] }

const label = (s: string, part: boolean) => (/session|\b5.?h/i.test(s) ? '5 hours' : !part && /week/i.test(s) ? 'This week' : /^(.+) week$/i.test(s) ? `${s.replace(/ week$/i, '')} this week` : s);
const windowsOf = (u: any): LimitWindow[] => (Array.isArray(u?.windows) ? u.windows : []).filter((w: any) => Number.isFinite(w?.used_percent)).map((w: any) => {
  const at = Date.parse(w.resets_at ?? ''); const part = w.scope === 'model'; return { label: label(String(w.label ?? 'Used'), part), used: Math.min(100, Math.max(0, w.used_percent)), resetsAt: Number.isFinite(at) ? at : null, ...(part ? { part } : {}) };
});
/** One account can be signed in twice, for example Claude and Claude Code. The same numbers and the same end mean the same account. Hermes itself already sorts out the accounts of one login. */
const same = (a: Row, b: Row) => { if (a.slug === b.slug || a.name !== b.name) return false; const [x, y] = [a, b].map((r) => r.windows.filter((w) => !w.part)); return x.length > 0 && x.length === y.length && x.every((w, i) => w.label === y[i].label && Math.abs(w.used - y[i].used) <= 3 && Math.abs((w.resetsAt ?? 0) - (y[i].resetsAt ?? 0)) < 120_000); };

/** Reads Hermes' list of models. `signed` names every login it still has, with or without numbers. */
export function readOptions(r: any): { rows: Row[]; signed: Set<string> } {
  const rows: Row[] = []; const signed = new Set<string>();
  for (const p of Array.isArray(r?.providers) ? r.providers : []) {
    if (!p?.authenticated || !p.slug) continue; signed.add(p.slug); const b = BRANDS.find(([re]) => re.test(p.slug)); const name = b?.[2] ?? String(p.name ?? p.slug);
    const each = Array.isArray(p.usage?.accounts) ? p.usage.accounts.map(windowsOf) : [windowsOf(p.usage)];
    each.forEach((windows: LimitWindow[], i: number) => { if (windows.length) rows.push({ slug: p.slug, id: i ? `${p.slug}:${i + 1}` : p.slug, name, windows }); });
  }
  return { rows, signed };
}

/** The key never leaves Hermes' own helper, and goes only to the service it belongs to. */
export const MONEY_PY = `import sys, json
out, sys.stdout = sys.stdout, sys.stderr
sys.path.insert(0, sys.argv[1])
from urllib.parse import urlsplit
import httpx
from hermes_cli.runtime_provider import resolve_runtime_provider as find
WHERE = {"deepseek": ("api.deepseek.com", "/user/balance"), "openrouter": ("openrouter.ai", "/api/v1/credits")}
r = {}
for n in sys.argv[2].split(","):
    try:
        host, at = WHERE[n]
        f = find(requested=n)
        key = str(f.get("api_key") or "")
        if not key or urlsplit(str(f.get("base_url") or "")).hostname != host: continue
        a = httpx.get("https://" + host + at, headers={"Authorization": "Bearer " + key, "Accept": "application/json"}, timeout=10)
        a.raise_for_status()
        b = a.json()
        if n == "deepseek":
            i = sorted(b.get("balance_infos") or [], key=lambda x: -float(x.get("total_balance") or 0))[0]
            r[n] = {"left": float(i["total_balance"]), "currency": str(i["currency"]), "ok": bool(b.get("is_available"))}
        else:
            left = float(b["data"]["total_credits"]) - float(b["data"]["total_usage"])
            r[n] = {"left": max(0.0, left), "currency": "USD", "ok": left > 0}
    except Exception: pass
out.write(json.dumps(r)); out.flush()
`;

export interface Deps { options(): Promise<any>; money(of: string[]): Promise<Record<string, Money>>; now(): number; wait(ms: number): Promise<void> }
export function createLimits(d: Deps) {
  let rows = new Map<string, Row & { at: number }>(); /** Logins last seen to be one account. */ const twins = new Map<string, Set<string>>(); const money = new Map<string, Money & { at: number }>(); let at = 0; let tried = 0; let paid = 0; let failed = false; let going: Promise<void> | null = null;
  const take = (r: any) => {
    const got = readOptions(r); const now = d.now(); const fresh = new Set(got.rows.map((x) => x.slug));
    for (const a of got.rows) for (const b of got.rows) if (a !== b) { const t = twins.get(a.id) ?? new Set(); if (same(a, b)) t.add(b.id); else t.delete(b.id); twins.set(a.id, t); }
    // Without new numbers the last ones stand for a while. A login that is gone takes its numbers along, and old numbers give way to new ones of the same account.
    rows = new Map([...[...rows].filter(([, x]) => got.signed.has(x.slug) && !fresh.has(x.slug) && now - x.at < OLD && !got.rows.some((y) => twins.get(x.id)?.has(y.id))), ...got.rows.map((x) => [x.id, { ...x, at: now }] as const)]);
    for (const k of money.keys()) if (!got.signed.has(k)) money.delete(k);
    return got.signed;
  };
  async function look(all: boolean) {
    tried = d.now();
    try {
      const signed = take(await d.options()); const ask = PREPAID.filter((p) => signed.has(p)); const due = ask.length > 0 && (all || d.now() - paid > MONEY);
      await Promise.all([
        d.wait(SETTLE).then(() => d.options()).then(take),
        due ? d.money(ask).then((m) => { paid = d.now(); for (const [k, v] of Object.entries(m)) money.set(k, { ...v, at: paid }); }).catch((e) => console.error('[limits] balance:', (e as Error).message)) : null,
      ]);
      at = d.now(); failed = false;
    } catch (e) { failed = true; if (!at && rows.size) at = tried; /* The first half of the look worked. */ console.error('[limits]', (e as Error).message.slice(0, 200)); }
  }
  const start = (all: boolean) => (going ??= look(all).finally(() => { going = null; }));
  function items(): Limit[] {
    const now = d.now(); const kept: (Row & { at: number })[] = [];
    // A window that has started again since is not known any more.
    for (const r of [...rows.values()].map((r) => ({ ...r, windows: r.windows.filter((w) => !w.resetsAt || w.resetsAt > now) })).filter((r) => r.windows.length).sort((a, b) => b.windows.length - a.windows.length)) if (!kept.some((k) => same(k, r))) kept.push(r);
    const out: Limit[] = kept.map((r) => ({ id: r.id, name: r.name, windows: r.windows, money: null, at: r.at }));
    for (const [k, m] of money) { if (now - m.at > OLD) continue; const mine = out.find((x) => x.id === k); const { at: when, ...v } = m; if (mine) { mine.money = v; mine.at = Math.min(mine.at, when); } else out.push({ id: k, name: BRANDS.find(([re]) => re.test(k))![2], windows: [], money: v, at: when }); }
    const place = (x: Limit) => { const i = BRANDS.findIndex(([, , n]) => n === x.name); return i < 0 ? 9 : i; };
    out.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const n = new Map<string, number>(); const many = new Set(out.map((x) => x.name).filter((x, i, all) => all.indexOf(x) !== i));
    return out.map((x) => { if (!many.has(x.name)) return x; const i = (n.get(x.name) ?? 0) + 1; n.set(x.name, i); return { ...x, name: `${x.name} ${i}` }; });
  }
  /** What is known comes at once; a new look runs behind it. `now` waits for that look. */
  return async (now = false): Promise<Limits> => {
    if (d.now() - tried > (now ? AGAIN : LOOK) || (failed && d.now() - tried > AGAIN)) void start(now);
    if (going && (now || !at)) await going;
    return { items: items(), at, failed };
  };
}

export function register(app: Hono<Env>, ctx: Ctx) {
  const limits = createLimits({
    options: () => ctx.gw.rpc('model.options'), now: Date.now, wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    async money(of) { const p = hermesPython(); if (!p) return {}; return runPython(p, MONEY_PY, [path.join(HERMES_HOME, 'hermes-agent'), of.join()], 40_000); },
  });
  app.get('/api/limits', async (c) => c.json(await limits(c.req.query('now') === '1')));
}
