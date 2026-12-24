import type { Context, Hono } from 'hono';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import { HERMES_HOME } from './config.ts';
import { childEnv } from './system.ts';
import type { Ctx, Env } from './ctx.ts';
import { RpcError } from './hermes/link.ts';
import { python } from './vault.ts';
import type { MarketItem, MarketPlugin, Plugin, PluginJob, PluginTier } from '../shared/types.ts';

const AGENT = process.env.HERMES_AGENT_DIR || path.join(HERMES_HOME, 'hermes-agent');
const KEY = /^[A-Za-z0-9][\w.-]{0,79}$/; const NAME = /^[a-z0-9_-]{1,64}$/; const SHA = /^[0-9a-f]{40}$/;
const PAGE = 30; const RANK: Record<PluginTier, number> = { official: 0, verified: 1, community: 2 };
interface Entry extends Omit<MarketPlugin, 'have' | 'no'> { parts: number; tooOld: boolean }

const CAPS = new Set(['ai', 'api', 'pwa', 'mcp', 'sms', 'tts', 'qq', 'a2a', 'irc', 'ui', 'cli', 'pdf', 'url', 'x']);
const SPELT: Record<string, string> = { xai: 'xAI', openai: 'OpenAI', openrouter: 'OpenRouter', whatsapp: 'WhatsApp', bluebubbles: 'BlueBubbles', qqbot: 'QQ bot', deepinfra: 'DeepInfra' };
/** `my-mail-replies` reads better as My mail replies. */
export const plain = (n: string) => { const w = n.split('/').pop()!.split(/[-_\s]+/).filter(Boolean).map((x) => (CAPS.has(x) ? x.toUpperCase() : SPELT[x] ?? x)).join(' '); return !w ? n : w.startsWith('xAI') ? w : w[0].toUpperCase() + w.slice(1); };
/** Built-in ones come in families, and two of them can share a name. */
const FAMILY: Record<string, string> = { platforms: 'chat', image_gen: 'pictures', video_gen: 'video', web: 'web search', browser: 'browser', dashboard_auth: 'sign-in', cron_providers: 'schedule', delegation: 'helpers' };
const family = (key: string) => { const [f, n] = key.split('/'); return n ? `${plain(n)} ${FAMILY[f] ?? plain(f).toLowerCase()}` : plain(key); };
/** Hermes' words, without the path of their home folder and never a page long. */
const words = (e: unknown) => String((e as Error)?.message ?? e).replaceAll(os.homedir(), '~').replace(/^enable refused: /, '').trim().slice(0, 400) || 'Hermes gave no reason';

/** Hermes said no, or never heard it. Anything else, a dropped line or a long silence, says nothing about how it ended. */
const refused = (e: unknown) => e instanceof RpcError || /not reachable/.test(String((e as Error)?.message));
const UNSURE = 'Hermes did not say how it ended. Look at the list before you try again.';

function readMarket(): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    const off = () => reject(new HttpError(503, 'The marketplace could not be opened on the computer', 'market')); let bin: string; try { bin = python(AGENT); } catch { return off(); }
    const p = spawn(bin, ['-I', path.join(import.meta.dirname, 'plugins.py'), AGENT], { cwd: AGENT, windowsHide: true, env: { ...childEnv(), HERMES_HOME, PYTHONDONTWRITEBYTECODE: '1', HERMES_DISABLE_LAZY_INSTALLS: '1' }, stdio: ['ignore', 'pipe', 'ignore'] });
    const out: Buffer[] = []; const late = setTimeout(() => p.kill('SIGKILL'), 45_000);
    p.on('error', () => { clearTimeout(late); off(); }); p.stdout.on('data', (d) => out.push(d));
    p.on('close', () => { clearTimeout(late); try { const l = JSON.parse(Buffer.concat(out).toString()); Array.isArray(l) && l.length ? resolve(l) : off(); } catch { off(); } });
  });
}
/** Hermes' own headings for what a new version adds, as they would say them. */
const ADDS: Record<string, string> = { 'host capabilities': 'Wants special permission', tools: 'Gives Hermes new tools', hooks: 'Runs by itself at certain moments', 'Python dependencies': 'Installs extra software on the computer', 'Desktop UI half': 'Adds a part to the Hermes desktop app', 'your sign-in for': 'Uses your sign-in for', 'your OAuth sign-in for': 'Uses your sign-in for' };
const wants = (l: string) => { const i = l.indexOf(': '); const h = ADDS[l.slice(0, i)]; return i < 0 || !h ? l : h.endsWith('for') ? `${h} ${l.slice(i + 2)}` : `${h}: ${l.slice(i + 2)}`; };
/** Why one cannot be added from here, or nothing. */
const cannot = (e: Entry) => (e.tooOld ? 'It needs a newer Hermes than the one on your computer.' : e.kind === 'desktop' && !e.parts ? 'It is made for the Hermes desktop app. Add it there.' : '');
/** A line for a list, without the marks that only mean something in a full page of text. */
const line = (t: string) => t.slice(0, 400).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*#]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 220);
/** Every word they typed has to be there; a hit in the name comes before one in the text, and Hermes' own before the rest. */
export function find(all: Entry[], q: string, kind: string): Entry[] {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const place = (e: Entry) => { const n = `${e.title || plain(e.name)} ${e.name}`.toLowerCase(); if (!w.length) return 0; if (w.every((x) => n.includes(x))) return n.startsWith(w[0]) ? 0 : 1; return w.every((x) => `${n} ${e.by} ${e.about}`.toLowerCase().includes(x)) ? 2 : -1; };
  return all.filter((e) => !kind || e.kind === kind).map((e) => ({ e, p: place(e) })).filter((x) => x.p >= 0).sort((a, b) => a.p - b.p || Number(!!cannot(a.e)) - Number(!!cannot(b.e)) || RANK[a.e.tier] - RANK[b.e.tier] || (a.e.title || plain(a.e.name)).localeCompare(b.e.title || plain(b.e.name))).map((x) => x.e);
}

export function register(app: Hono<Env>, ctx: Ctx, opts: { market?: () => Promise<Entry[]>; settle?: number } = {}) {
  const read = opts.market ?? readMarket;
  let shop: { at: number; all: Entry[] } | null = null; let going: Promise<Entry[]> | null = null;
  const market = () => {
    if (shop && Date.now() - shop.at < 30 * 60_000) return Promise.resolve(shop.all);
    going ??= read().then((all) => { shop = { at: Date.now(), all }; return all; }).finally(() => { going = null; });
    if (!shop) return going; going.catch(() => {}); return Promise.resolve(shop.all);
  };
  let have: { at: number; rows: any[] } | null = null; let turn = 0; const stale = () => { have = null; turn++; };
  const ask = (action: string, p: object = {}, ms = 90_000) => ctx.gw.rpc('plugins.manage', { action, ...p }, ms);
  const rows = async (old = 0) => { if (have && Date.now() - have.at < old) return have.rows; const t = turn; const r = await ask('list').catch((e) => { throw new HttpError(503, words(e), 'hermes'); }); if (t === turn) have = { at: Date.now(), rows: r.plugins ?? [] }; return (r.plugins ?? []) as any[]; };
  const titled = (r: any) => shop?.all.find((e) => e.name === r.catalog_name)?.title || plain(r.name);
  const shown = (r: any): Plugin => {
    const from = r.source === 'bundled' ? 'builtin' : r.catalog_name ? 'market' : 'own'; const about = String(r.description ?? '').trim();
    return { key: r.key, name: from === 'builtin' ? family(r.key) : titled(r), about: about.slice(0, 4000), version: String(r.version ?? ''), on: r.status === 'enabled', from, update: from === 'market' && !!r.update_available, outside: from === 'own' && !!r.update_available, next: r.update_available && r.catalog_version !== r.version ? String(r.catalog_version ?? '') : '', fixed: from === 'builtin' ? 'Part of Hermes. Changed on the computer.' : '' };
  };
  /** One they may change from here: never a built-in one. */
  const mine = async (key: string) => { const r = KEY.test(key) ? (await rows()).find((x) => x.key === key && x.source !== 'bundled') : null; if (!r) throw new HttpError(404, 'That plugin is not on the computer any more', 'plugin'); return r; };
  const holds = (all: any[], name: string) => all.find((r) => r.source !== 'bundled' && (r.catalog_name ? r.catalog_name === name : r.key === name))?.key ?? null;

  // Counted from the clock, so a number is never used again after a restart.
  let n = Date.now(); let jobs: PluginJob[] = []; let taken = false; const asked = new Map<number, { sha: string; commit?: string; hash?: string; host?: boolean }>();
  /** One change at a time. Hermes does not queue them, and two would write its settings over each other. */
  const take = (c: Context<Env>, action: string, detail: string) => { if (taken) throw new HttpError(409, 'Another plugin is being changed. Try again when it is done.', 'busy'); ctx.audit(c.var.device?.id ?? null, action, detail); taken = true; };
  const nap = (ms: number) => new Promise((ok) => setTimeout(ok, ms).unref());
  /** Hermes' answer was lost, and it may still be busy: look at the list until it shows the change, and let nothing else start before then. */
  const settle = async (landed: (l: any[]) => boolean) => { let last: any[] = []; for (let i = 0; i < 24; i++) { await nap(opts.settle ?? 5000); stale(); last = await rows().catch(() => last); if (landed(last)) return { ok: true, last }; } return { ok: false, last }; };
  /** Fetching and checking one can outlast the phone's connection, so it runs here and the page looks in on it. `landed` tells from the list whether it worked, for when Hermes' answer was lost. */
  const work = (j: Pick<PluginJob, 'name' | 'title' | 'what'>, run: (id: number) => Promise<Partial<PluginJob>>, landed: (l: any[]) => boolean) => {
    const job: PluginJob = { id: ++n, state: 'busy', text: '', more: [], warn: false, ...j }; jobs = [...jobs.filter((x) => x.name !== j.name), job].slice(-8);
    const lost = async (): Promise<Partial<PluginJob>> => { const { ok, last } = await settle(landed); return ok ? { state: 'done', text: 'Hermes was cut off while finishing, so check that it works.', warn: true } : j.what === 'add' && holds(last, j.name) ? { state: 'done', text: 'It is on the computer but turned off, because Hermes was cut off before it finished.', warn: true } : { state: 'unsure', text: UNSURE }; };
    void run(job.id).catch((e) => (refused(e) ? { state: 'failed' as const, text: words(e) } : lost())).then((r) => { stale(); taken = false; Object.assign(job, { state: 'done' }, r); });
    return job;
  };
  /** A quick one the page waits for. */
const quick = async (p: object, action: string, landed: (l: any[]) => boolean) => {
    const free = () => { stale(); taken = false; };
    try { const x = await ask(action, p, 150_000); free(); return x; } catch (e) { if (refused(e)) { free(); throw new HttpError(502, words(e), 'hermes'); } void settle(landed).then(free, free); throw new HttpError(504, UNSURE, 'unsure'); }
  };
  /** What Hermes really did with it. It only counts as working when Hermes says it started. */
  const after = (r: any, kind = ''): Partial<PluginJob> => {
    if (r?.unchanged) return { text: '' }; const w = (text: string) => ({ text, warn: true });
    if (r?.missing_env?.length) return w(`Needs ${r.missing_env.join(', ')} set on the computer before it works.`); if (r?.activation?.load_error) return w('It is on the computer, but Hermes could not start it.');
    if (r?.restart_required) return w('Starts when Hermes next restarts.'); if (!r?.activation) return w(kind === 'memory' ? 'It is on the computer. To use it, choose it as the memory there.' : 'It is on the computer, but Hermes has not started it. It may need setting up there.');
    return { text: 'Works from the next chat.' };
  };
  const kindOf = (r: any) => shop?.all.find((e) => e.name === r.catalog_name)?.kind;

  app.get('/api/plugins', async (c) => {
    // The marketplace knows their proper names; it is worth a moment, never a long wait.
    const [l] = await Promise.all([rows(), Promise.race([market().catch(() => {}), nap(2500)])]); const all = l.map(shown).sort((a, b) => a.name.localeCompare(b.name));
    return c.json({ mine: all.filter((p) => p.from !== 'builtin'), builtin: all.filter((p) => p.from === 'builtin'), jobs });
  });
  app.get('/api/plugins/jobs', (c) => c.json(jobs));
  app.delete('/api/plugins/jobs/:id', (c) => { const id = Number(c.req.param('id')); jobs = jobs.filter((j) => j.id !== id || j.state === 'busy'); asked.delete(id); return c.json({ ok: true }); });
  app.get('/api/plugins/market', async (c) => {
    const [all, got] = await Promise.all([market(), rows(60_000).catch(() => [])]); const from = Math.max(0, Number(c.req.query('from')) | 0);
    const q = String(c.req.query('q') ?? '').slice(0, 80); const kind = String(c.req.query('kind') ?? ''); const hits = find(all, q, kind); const size = Math.min(600, Math.max(PAGE, Number(c.req.query('n')) | 0));
    const items: MarketItem[] = hits.slice(from, from + size).map((e) => ({ name: e.name, title: e.title || plain(e.name), about: line(e.about), by: e.by, tier: e.tier, kind: e.kind, have: holds(got, e.name) }));
    return c.json({ items, total: hits.length, next: from + size < hits.length ? from + size : null, all: all.length });
  });
  app.get('/api/plugins/market/:name', async (c) => {
    const [all, got] = await Promise.all([market(), rows(60_000).catch(() => [])]); const e = all.find((x) => x.name === c.req.param('name')); if (!e) throw new HttpError(404, 'That one is not in the marketplace any more', 'market');
    const { parts, tooOld, ...rest } = e; return c.json({ ...rest, title: e.title || plain(e.name), repo: /^https:\/\//.test(e.repo) ? e.repo : '', have: holds(got, e.name), no: cannot(e) } satisfies MarketPlugin);
  });
  /** Their yes counts only for the question still open, about the version it was asked for. */
  const agreed = (yes: unknown, name: string, sha: string) => { const j = jobs.find((x) => x.id === yes && x.name === name && x.state === 'ask'); const q = j && asked.get(j.id); return q && q.sha === sha ? q : null; };

  /** The copy of the marketplace in hand is behind, so the next look reads it afresh. */
  const moved = () => { shop = null; return { state: 'failed' as const, text: 'A newer version came out since you opened this. Look at it again, then add it.' }; };
  // Only a name from the reviewed catalog, at the exact version they were shown. There is no way to add a link or to skip Hermes' own check.
  app.post('/api/plugins/market/:name/add', async (c) => {
    const name = c.req.param('name'); const b = await body(c); const e = NAME.test(name) ? (await market()).find((x) => x.name === name) : null; if (!e) throw new HttpError(404, 'That one is not in the marketplace any more', 'market'); if (cannot(e)) throw new HttpError(409, cannot(e), 'cannot');
    const sha = b.yes ? asked.get(Number(b.yes))?.sha ?? '' : String(b.sha ?? ''); if (!SHA.test(sha) || sha !== e.sha) throw new HttpError(409, 'A newer version came out since you opened this. Close it and look again.', 'moved'); if (holds(await rows(), name)) throw new HttpError(409, 'You already have that one.', 'have');
    const ok = agreed(b.yes, name, sha); take(c, 'plugin.add', `${name} ${sha}`);
    return c.json(work({ name, title: e.title || plain(name), what: 'add' }, async (id) => {
      let commit = ok?.commit ?? sha;
      if (!ok) { // Some want a special permission. They see it in words before anything is put on the computer.
        const x = await ask('inspect', { catalog_name: name }, 900_000).catch((err) => { if (refused(err)) throw err; return null; }); if (!x) return { state: 'failed', text: 'Hermes was cut off before anything was added. Try again.' }; if (!x.ok) return { state: 'failed', text: words(x.error ?? '') }; // The catalog may name a release, and Hermes answers with the commit behind it. It has only moved if the catalog itself says something else now.
        if (x.sha && x.sha !== sha) { shop = null; if ((await market()).find((y) => y.name === name)?.sha !== sha) return moved(); commit = x.sha; } const want: string[] = x.capabilities?.declared ?? [];
        if (want.length) { asked.set(id, { sha, commit, hash: x.capabilities.hash }); return { state: 'ask', text: 'It asks for more than most plugins do.', more: want.map((k) => String(x.capabilities.descriptions?.[k] ?? k)) }; }
      }
      const r = await ask('install', { catalog_name: name, inspected_sha: commit, enable: true, ...(ok?.hash ? { capability_consent: { sha: commit, hash: ok.hash } } : {}) }, 900_000).catch((x) => { if (/^enable refused: /.test(x?.message ?? '')) return { refused: words(x) }; if (x?.data?.reason === 'source_moved') return { moved: true }; throw x; });
      if (r.moved) return moved();
      return r.refused ? { text: `It is on the computer but turned off, because Hermes said: ${r.refused}`, warn: true } : after(r, e.kind);
    }, (l) => l.some((x) => x.key === holds(l, name) && x.status === 'enabled')), 202);
  });
  app.post('/api/plugins/:key/on', async (c) => {
    const { on } = await body(c); if (typeof on !== 'boolean') throw new HttpError(400, 'On or off?', 'bad'); const r = await mine(c.req.param('key')); take(c, on ? 'plugin.on' : 'plugin.off', r.key);
    if (!on) { const x = await quick({ key: r.key, enable: false }, 'toggle', (l) => !l.some((y) => y.key === r.key && y.status === 'enabled')); return c.json({ ok: true, text: x.unchanged ? '' : 'Stops fully when Hermes next restarts.' }); }
    // Turning one on can mean fetching what it is built with, which takes as long as adding it.
    return c.json(work({ name: r.key, title: titled(r), what: 'on' }, async () => after(await ask('toggle', { key: r.key, enable: true }, 900_000), kindOf(r)), (l) => l.some((x) => x.key === r.key && x.status === 'enabled')), 202);
  });
  app.post('/api/plugins/:key/update', async (c) => {
    const { yes } = await body(c); const r = await mine(c.req.param('key')); if (!r.catalog_name) throw new HttpError(409, 'Hermes does not review this one, so update it on the computer.', 'own');
    const ok = agreed(yes, r.key, r.catalog_sha); take(c, 'plugin.update', r.key);
    return c.json(work({ name: r.key, title: titled(r), what: 'update' }, async (id) => {
      const x = await ask('update', { name: r.key, ...(ok ? { accept_capabilities: true } : {}) }, 900_000); const more: string[] = (x.delta_lines ?? []).map(String);
      if (x.consent_required) { asked.set(id, { sha: x.sha ?? '', host: more.some((l) => /^host capabilit/i.test(l)) }); return { state: 'ask', text: 'The new version wants to do more than the one you have.', more: more.map(wants) }; }
      if (x.scan_blocked) return { state: 'failed', text: "Hermes' safety check stopped the new version. The one you have was not touched." }; if (x.ok === false) return { state: 'failed', text: words(x.error ?? '') };
      return x.unchanged ? { text: 'Already the newest one.' } : ok?.host ? { text: 'It is updated, but its new permission has to be allowed on the computer.', warn: true } : r.status === 'enabled' ? after(x, kindOf(r)) : { text: 'It is still turned off.' };
    }, (l) => l.some((x) => x.key === r.key && !!x.installed_sha && x.installed_sha !== r.installed_sha)), 202);
  });
  // What they or Hermes made exists only on this computer, so only a marketplace one, which can be added again, can go.
  app.delete('/api/plugins/:key', async (c) => {
    const r = await mine(c.req.param('key')); if (!r.catalog_name) throw new HttpError(409, 'This one did not come from the marketplace, so it can only be removed on the computer.', 'own'); take(c, 'plugin.remove', r.key);
    await quick({ name: r.key }, 'remove', (l) => l.length > 0 && !l.some((y) => y.key === r.key)); return c.json({ ok: true, text: r.status === 'enabled' ? 'It stops fully when Hermes next restarts.' : '' });
  });
}
