import type { DatabaseSync } from 'node:sqlite';
import type { Settings } from '../shared/types.ts';
import type { Bus } from './ctx.ts';

export const DEFAULTS: Settings = {
  quietFrom: null, quietTo: null, previews: true, notifyReplies: 'long', notifyCrons: true, notifyEvents: true, notifyReports: true,
  ladder: [1, 3, 10, 30, 60], theme: 'auto', design: 'room', voice: 'cove', transcriber: 'chatgpt', confirmVoiceNotes: true, updates: true, categories: [],};
export function createSettings(db: DatabaseSync, bus: Bus) {
  const read = db.prepare("SELECT value FROM kv WHERE key='settings'");
  const write = db.prepare("INSERT INTO kv(key,value) VALUES('settings',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const get = (): Settings => ({ ...DEFAULTS, ...JSON.parse((read.get() as { value: string } | undefined)?.value ?? '{}') });
  return { get, set(patch: Partial<Settings>) { const was = get(); const next = { ...was, ...patch }; if (patch.heads) next.heads = { ...patch.heads, ...was.heads }; // the first one given wins, whichever device asks
    write.run(JSON.stringify(next)); bus.emit({ type: 'settings', settings: next }); return next; } };
}
