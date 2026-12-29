import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import type { Category } from '../shared/types.ts';
import { body } from './body.ts';
import { HttpError } from './cards.ts';
import type { Ctx, Env } from './ctx.ts';

const MOST = 30;
/** The owner's own names to sort chats and bots under. The list travels with the settings, so every device has it at once; which one a chat is in is kept with the chat. */
export function register(app: Hono<Env>, ctx: Ctx) {
  const all = () => ctx.settings.get().categories; const put = (categories: Category[]) => { ctx.settings.set({ categories }); };
  const word = (v: unknown) => { const n = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 30) : ''; if (!n) throw new HttpError(400, 'Give it a name first', 'no_name'); return n; };
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const need = (id: string) => { const c = all().find((x) => x.id === id); if (!c) throw new HttpError(404, 'That category is gone', 'no_category'); return c; };
  app.post('/api/categories', async (c) => {
    const name = word((await body(c)).name); const l = all(); const had = l.find((x) => same(x.name, name)); if (had) return c.json(had);
    if (l.length >= MOST) throw new HttpError(409, `${MOST} categories is the most. Delete one first.`, 'full');
    const one = { id: randomUUID().slice(0, 8), name }; put([...l, one]); return c.json(one);
  });
  app.patch('/api/categories/:id', async (c) => {
    const one = need(c.req.param('id')); const b = await body(c); const l = [...all()];
    if (b.name !== undefined) { const name = word(b.name); if (l.some((x) => x.id !== one.id && same(x.name, name))) throw new HttpError(409, `There is already a category called ${name}`, 'taken'); l[l.findIndex((x) => x.id === one.id)] = { ...one, name }; }
    if (Number.isInteger(b.to)) { const [x] = l.splice(l.findIndex((y) => y.id === one.id), 1); l.splice(Math.max(0, Math.min(l.length, b.to)), 0, x); }
    put(l); return c.json(l.find((x) => x.id === one.id));
  });
  /** Only the name goes. The chats that were in it are where they always were. */
  app.delete('/api/categories/:id', (c) => {
    const one = need(c.req.param('id')); ctx.db.prepare('UPDATE topic_prefs SET category=NULL WHERE category=?').run(one.id); put(all().filter((x) => x.id !== one.id)); ctx.topics.touch(''); return c.json({ ok: true });
  });
}
