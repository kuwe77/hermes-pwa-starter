import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { Card } from '../shared/types.ts';
import { createBus } from '../server/bus.ts';
import { createCards } from '../server/cards.ts';
import { openStore } from '../server/db.ts';
import { blank, createMerge } from '../server/sources/hub.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-jobs-')); after(() => fs.rmSync(root, { recursive: true, force: true }));
const risk = (jobs: object, id: string) => { const file = path.join(root, 'c.json'); fs.writeFileSync(file, JSON.stringify({ jobs })); return execFileSync(process.execPath, ['-e', `import(${JSON.stringify(path.join(import.meta.dirname, '../server/cron-safety.ts'))}).then((m) => console.log(JSON.stringify(m.safetyOf({ id: ${JSON.stringify(id)} }))))`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HERMES_PWA_CONFIG: file } }); };

test('jobs marked in config.json are guarded, and a slip in the word stops the app instead of dropping the guard', () => {
  assert.deepEqual(JSON.parse(risk({ aa: { risk: 'blocked', effect: 'Posts in public.' } }, 'aa')), { risk: 'blocked', effect: 'Posts in public.' });
  assert.equal(JSON.parse(risk({ aa: { risk: 'blocked' } }, 'bb')).risk, 'careful');
  assert.throws(() => risk({ aa: { risk: 'block' } }, 'aa'), /jobs\.aa\.risk must be/);
});

test('a card that was answered stays answered while its source still lists it', async () => {
  const db = openStore(':memory:'); const bus = createBus(); const cards = createCards(db, bus, { opened() {}, settled() {} }); let runs = 0;
  cards.onPress('custom', async () => { runs++; return { state: 'done', result: 'Started' }; });
  const merge = createMerge({ db, cards, files: { capture: () => null, media: () => null } } as any); const at = Date.now();
  const draft = () => ({ card: blank({ id: 'idea:1', source: 'custom', topicId: null, title: 'T', body: '', state: 'open', needsYou: true, createdAt: at, updatedAt: at, actions: [{ id: 'yes', label: 'Do it', style: 'primary', kind: 'press' }] } as Card) });
  assert.equal(merge.put(draft()), true); await cards.press('idea:1', 'yes', {}, { id: 'd' } as any);
  assert.equal(merge.put(draft()), false); assert.deepEqual([cards.get('idea:1')!.state, cards.get('idea:1')!.result, runs], ['done', 'Started', 1]);
  await assert.rejects(cards.press('idea:1', 'yes', {}, { id: 'd' } as any)); assert.equal(runs, 1);
});
