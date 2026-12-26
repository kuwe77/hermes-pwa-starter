/** `npm run plugin`: puts this app's plugin into your Hermes and turns it on, so it gives you the app's address, or a sign-in code, when you ask for one in Telegram. Run it again after an update.
 *  `-- --again` only brings a plugin that is there already up to date, and leaves it off if it is off. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, HERMES_HOME } from '../server/config.ts';
import { control } from '../server/hermes/control.ts';
import { APP, git } from '../server/release.ts';
import { program } from '../server/system.ts';

const NAME = 'hermes-pwa'; const to = path.join(HERMES_HOME, 'plugins', NAME); const from = path.join(import.meta.dirname, '../plugin', NAME);
if (!fs.existsSync(HERMES_HOME)) { console.error(`Hermes was not found in ${HERMES_HOME}.`); process.exit(1); }
const AGAIN = process.argv.includes('--again'); const FILES = ['readonly.py', 'pa.py', '__init__.py', 'plugin.yaml'];
if (AGAIN && (!fs.existsSync(path.join(to, 'plugin.yaml')) || FILES.every((f) => fs.existsSync(path.join(to, f)) && fs.readFileSync(path.join(to, f)).equals(fs.readFileSync(path.join(from, f)))))) process.exit(0);
// One they, or Hermes, changed by hand is not any version of ours, and is left as it is.
if (AGAIN) for (const f of FILES.filter((x) => fs.existsSync(path.join(to, x)))) {
  const at = `plugin/${NAME}/${f}`; const id = (await git(APP, ['hash-object', `--path=${at}`, '--', path.join(to, f)])).trim();
  if (!(await git(APP, ['log', '--format=', '--raw', '--no-abbrev', 'HEAD', '--', at])).includes(id)) { console.log(`${f} was changed in ${to}. It is left as it is.`); process.exit(3); }
}
fs.mkdirSync(to, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(from, f), path.join(to, f));
// The running Hermes does not know about a data folder of your own, so it is written down beside the plugin.
const note = path.join(to, 'data_dir.txt'); if (process.env.HERMES_PWA_DATA) fs.writeFileSync(note, DATA_DIR); else fs.rmSync(note, { force: true });
const hermes = program('hermes', [path.join(HERMES_HOME, 'hermes-agent', '.hermes', 'bin'), path.join(HERMES_HOME, 'bin')]);
const on = AGAIN || !!hermes && spawnSync(hermes, ['-p', 'default', 'plugins', 'enable', NAME], { stdio: 'inherit', windowsHide: true, env: { ...process.env, HERMES_HOME } }).status === 0;
if (!on) { console.log(`The plugin is in ${to}, but not on yet. Run: hermes -p default plugins enable ${NAME}`); process.exit(1); }
// A plugin that was already on keeps its old code until Hermes reads it again. This does not restart Hermes.
const again = await control('reload-plugins', { home: HERMES_HOME }, 30_000).then((r) => r?.reloaded !== false, () => false);
console.log(again ? 'Done. For the address of the app, ask your Hermes in your direct Telegram chat, or send it /pwa. For a sign-in code, send /pwa code.' : 'The plugin is on. It starts working when Hermes next restarts.');
if (AGAIN && !again) process.exitCode = 1;
