/** What a Telegram topic is called when nobody typed its name anywhere: from the app's plugin in Hermes (Python) to the name in the list. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { clear } from './clear.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hpwa-names-')); const H = path.join(root, 'hermes'); const D = path.join(root, 'data'); fs.mkdirSync(H); fs.mkdirSync(D); const G = '-1009';
Object.assign(process.env, { HERMES_HOME: H, HERMES_PWA_DATA: D, HERMES_PWA_CONFIG: path.join(D, 'config.json') });
fs.writeFileSync(path.join(D, 'config.json'), JSON.stringify({ telegram: { userId: '7', groupId: G }, topics: { 9: 'Mine' } }));
const h = new DatabaseSync(path.join(H, 'state.db')); const key = (n: string) => `agent:main:telegram:group:${G}:${n}`;
h.exec(`CREATE TABLE sessions(id TEXT PRIMARY KEY, session_key TEXT, started_at REAL, title TEXT); CREATE TABLE gateway_routing(scope TEXT DEFAULT '', session_key TEXT, entry_json TEXT, updated_at REAL, PRIMARY KEY(scope, session_key));`);
const chat = (n: string, id: string, at: number, title: string | null) => { h.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(id, key(n), at, title); h.prepare('INSERT OR REPLACE INTO gateway_routing(session_key,entry_json,updated_at) VALUES(?,?,?)').run(key(n), JSON.stringify({ session_id: id, origin: { chat_name: 'My / group' } }), at); };
const { topicNames } = await import('../server/hermes/names.ts'); const { routes, stateDb } = await import('../server/hermes/history.ts');
after(() => { h.close(); stateDb().close(); clear(root); });
const name = (n: string) => topicNames(routes()).get(n);

test('a topic nobody named takes the title Hermes gave its chat, and keeps it until the next chat there has one', () => {
  chat('1506', 'a', 1, 'Meta Ads  Report #2'); chat('4400', 'b', 1, null); chat('1', 'g', 1, 'Hello there');
  assert.equal(name('1506'), 'Meta Ads Report', 'without the number Hermes puts on the parts of a long chat'); assert.equal(name('4400'), undefined); assert.equal(name('1'), 'General');
  chat('1506', 'c', 2, null); assert.equal(name('1506'), 'Meta Ads Report'); h.prepare('UPDATE sessions SET title=? WHERE id=?').run('Budget January', 'c'); assert.equal(name('1506'), 'Budget January');
});

const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import sys;sys.exit(sys.version_info<(3,9))']).status === 0);
const PY = `import importlib.util, json, sys
from types import SimpleNamespace as N
d = sys.argv[1]; s = importlib.util.spec_from_file_location("p", d + "/__init__.py", submodule_search_locations=[d]); m = importlib.util.module_from_spec(s); sys.modules["p"] = m; s.loader.exec_module(m)
hooks = {}
class Ctx:
    def get_config(self, k, default=None): return default
    def __getattr__(self, n): return lambda *a, **k: None
    def register_hook(self, n, f): hooks[n] = f
m.register(Ctx()); f = hooks["pre_gateway_dispatch"]; made = lambda n: N(forum_topic_created=N(name=n))
def say(chat, thread, message, platform="telegram"): return f(event=N(source=N(platform=N(value=platform), chat_id=chat, thread_id=thread), raw_message=message), gateway=None, session_store=None)
G = "${G}"
out = [say(G, "1506", N(reply_to_message=made("Iklan 📈"))), say(G, "4400", N(reply_to_message=N(text="an answer to somebody"))), say("-1", "8", N(reply_to_message=made("Another group"))), say(G, None, N(reply_to_message=made("No topic"))), say(G, "77", N(reply_to_message=made("Not Telegram")), "slack"), say(G, "9", N(reply_to_message=made("Theirs"))), f(event=None), f()]
sys.exit(any(x is not None for x in out))`;
test('the name Telegram has for a topic goes before that title, for this group only, and no message is ever held up', { skip: python ? false : 'needs Python' }, () => {
  const r = spawnSync(python!, ['-B', '-c', PY, path.join(import.meta.dirname, '../plugin/hermes-pwa')], { encoding: 'utf8', env: { ...process.env } }); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(D, 'topic-names.json'), 'utf8')), { [G]: { 1506: 'Iklan 📈', 9: 'Theirs' } }); assert.deepEqual(fs.readdirSync(D).filter((f) => f.endsWith('.tmp')), []);
  assert.equal(name('1506'), 'Iklan 📈'); assert.equal(name('4400'), undefined);
});

test('a name from Hermes’ own settings goes before both, also when it or the group has a slash in it', () => {
  fs.writeFileSync(path.join(H, 'channel_directory.json'), JSON.stringify({ platforms: { telegram: [{ id: `${G}:1506`, name: 'My / group / Sales / Ads' }, { id: `${G}:4400`, name: 'My / group / topic 4400' }, { id: `${G}:5`, name: 'Work / Home' }, { id: '-1:6', name: 'Other' }] } }));
  assert.deepEqual([name('1506'), name('4400'), name('5'), name('6')], ['Sales / Ads', undefined, 'Work / Home', undefined]);
  fs.writeFileSync(path.join(H, 'channel_directory.json'), '{"platf'); assert.equal(name('1506'), 'Sales / Ads', 'half a file changes nothing');
});
