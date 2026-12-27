import { g } from './browser.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const { formats, micError, record } = await import('../src/lib/voice.ts');
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';
const on = (ua: string, mediaDevices?: unknown) => Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: ua, platform: 'MacIntel', maxTouchPoints: ua === PHONE ? 5 : 0, mediaDevices } });
const no = (message: string, name = 'NotAllowedError') => new DOMException(message, name);
afterEach(() => { delete g.MediaRecorder; delete g.AudioContext; });

test('a refused microphone says what to do on the device in hand', () => {
  on(PHONE); assert.match(micError(no('')), /choose Allow.*open it again/);
  on(CHROME); assert.match(micError(no('Permission dismissed')), /not allowed yet/); assert.match(micError(no('Permission denied by system')), /computer's privacy settings/); assert.match(micError(no('Permission denied')), /browser's settings for this site/);
  for (const m of ['', 'Permission dismissed', 'Permission denied by system', 'Permission denied']) assert.doesNotMatch(micError(no(m)), /iPhone/);
  assert.equal(micError(no('', 'NotFoundError')), 'No microphone found.');
});

test('each browser records in the format it really makes', () => { assert.equal(formats(PHONE)[0], 'audio/mp4'); assert.equal(formats(CHROME)[0], 'audio/webm;codecs=opus'); });

test('a page without a microphone says so in words', async () => { on(CHROME); await assert.rejects(record(), (e) => micError(e) === 'No microphone found.'); });

test('an answer that comes after a newer press closes that microphone', async () => {
  let stopped = 0; let allow = (_: unknown) => {}; on(CHROME, { getUserMedia: () => new Promise((ok) => { allow = ok; }) });
  let last = true; const r = record(() => last); last = false; allow({ getTracks: () => [{ stop: () => { stopped++; } }] });
  assert.equal(await r, null); assert.equal(stopped, 1);
});
