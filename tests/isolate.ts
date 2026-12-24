/** Loaded before every test file: nothing a test does may reach your own Hermes, your own app data or your own settings. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
if (!process.env.HERMES_PWA_TEST) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hermes-pwa-test-'));
  Object.assign(process.env, { HERMES_PWA_TEST: root, HERMES_PWA_DATA: path.join(root, 'data'), HERMES_HOME: path.join(root, 'hermes'), HERMES_PWA_CONFIG: path.join(import.meta.dirname, 'config.json'), TZ: 'Asia/Singapore' });
  process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
}
