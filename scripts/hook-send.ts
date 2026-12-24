/** Signs a sample event and posts it to the app on this computer.
 *  node scripts/hook-send.ts <source> [--file payload.json] [--port 9140]
 *  A sample is marked as a test. A payload from --file is marked too, unless --real is given. */
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { PORT } from '../server/config.ts';
import { readSecrets, samplePayload, signedRequest, SOURCES } from '../server/hooks.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { file: { type: 'string' }, port: { type: 'string' }, real: { type: 'boolean' } } });
const source = positionals[0];
const stop = (msg: string): never => { console.error(msg); process.exit(1); };
if (!source || !Object.hasOwn(SOURCES, source)) stop(`Which source? One of: ${Object.keys(SOURCES).join(', ')}`);
const secret = readSecrets()[source] ?? stop('No signing key yet. Start the app once and it will make one.');
const payload = values.file ? { ...JSON.parse(fs.readFileSync(values.file, 'utf8')), ...(values.real ? {} : { pwa_test: true }) } : samplePayload(source);
const url = `http://127.0.0.1:${Number(values.port) || PORT}/hooks/${source}`;
try {
  const r = await fetch(url, signedRequest(payload, secret));
  console.log(r.status, await r.text());
  if (!r.ok) process.exit(1);
} catch { stop(`Nothing is answering at ${url}. Is the app running?`); }
