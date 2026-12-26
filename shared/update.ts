/** Versions and what is new in them. A version is ready when the project has a tag for it, such as v0.3.0; what is pushed in between is not offered. */
export interface News { version: string; items: string[] }
/** Where a running update is. `get`: fetching it. `try`: building it and starting it once beside the app. `switch`: putting it in place. `back`: the old one is being put back. */
export type Step = 'get' | 'try' | 'switch' | 'back';
export interface UpdatePage {
  /** The version that is running. */
  version: string;
  next: { version: string; news: News[] } | null;
  /** Why the button cannot do it, in words. `ask`: Hermes can. */
  no: { text: string; ask: boolean } | null;
  checkedAt: number | null; /** Why the last look failed. */ trouble: string | null;
  run: { state: 'running'; step: Step; to: string } | { state: 'done'; to: string; at: number; news: News[]; note: string | null } | { state: 'failed'; to: string; at: number; text: string } | null;
}

const VERSION = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,5})$/;
export const parts = (v: string): number[] | null => VERSION.exec(v.trim())?.slice(1).map(Number) ?? null;
/** Is `a` a later version than `b`? What is not a version is never later. */
export function later(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)]; if (!x) return false; if (!y) return true;
  const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i];
}
/** The latest version among the lines of `git ls-remote --tags --refs`. */
export const latest = (lines: string): string | null => [...lines.matchAll(/\srefs\/tags\/(v\S+)$/gm)].map((m) => m[1]).filter((t) => t.startsWith('v') && parts(t)).reduce<string | null>((best, t) => (!best || later(t, best) ? t : best), null)?.slice(1) ?? null;
/** The parts of CHANGELOG.md between two versions: each starts with `## 0.3.0`, and each point is one line that starts with `- `. */
export function news(changelog: string, from: string, to: string): News[] {
  return changelog.replaceAll('\r', '').split(/^## /m).slice(1).map((s) => { const [head, ...rest] = s.split('\n'); return { version: head.trim().split(/\s/)[0].replace(/^v/, ''), items: rest.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim().slice(0, 400)).slice(0, 20) }; })
    .filter((n) => parts(n.version) && later(n.version, from) && !later(n.version, to)).slice(0, 12);
}
