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
  let last = true; const r = record(() => last); await new Promise((ok) => setTimeout(ok)); last = false; allow({ getTracks: () => [{ stop: () => { stopped++; } }] });
  assert.equal(await r, null); assert.equal(stopped, 1);
});

const { chooseMic, listMics, micName, openMic } = await import('../src/lib/mic.ts'); const { silentFrom } = await import('../src/lib/voice.ts');
const input = (deviceId: string, label: string) => ({ kind: 'audioinput', deviceId, label });
const DOCK = [input('d1', 'USB Audio (17e9:6000)'), input('k2', 'K20 (301a:7c19)'), input('default', 'Default - K20 (301a:7c19)'), { kind: 'audiooutput', deviceId: 'x', label: 'Speakers' }];

/** A browser like the one on the Mac: a wish is passed over, only what is insisted on counts. */
const strict = (all: { deviceId: string; label: string; kind: string }[], broken: string[] = [], asked: unknown[] = []) => ({ enumerateDevices: async () => all, getUserMedia: async ({ audio }: any) => {
  asked.push(audio.deviceId); const want = audio.deviceId?.exact; const d = want ? all.find((x) => x.deviceId === want && x.kind === 'audioinput') : all[0]; if (!d) throw no('', 'OverconstrainedError'); if (broken.includes(d.deviceId)) throw no('', 'NotReadableError');
  return { getTracks: () => [{ stop() {} }], getAudioTracks: () => [{ label: d.label }] };
} });
const heard = async () => { const { stream, missed } = await openMic({}); return [micName(stream.getAudioTracks()[0].label.replace('Default - ', '')), missed]; };

test('the microphone that was picked is the one that opens, also in a browser that passes over wishes', async () => {
  on(CHROME, strict(DOCK)); assert.deepEqual(await heard(), ['K20', ''], 'left alone: the one the computer is set to');
  assert.deepEqual(await listMics(), { list: [{ id: 'd1', name: 'USB Audio' }, { id: 'k2', name: 'K20' }], usual: 'K20' });
  chooseMic({ id: 'd1', name: 'USB Audio' }); assert.deepEqual(await heard(), ['USB Audio', '']);
  chooseMic({ id: 'k2', name: 'K20' }); const asked: unknown[] = []; on(CHROME, strict(DOCK, [], asked)); assert.deepEqual(await heard(), ['K20', '']); assert.deepEqual(asked, [{ exact: 'k2' }], 'never a mere wish');
});
test('a microphone that is gone or taken gives way to the next one, and that is said', async () => {
  chooseMic({ id: 'd1', name: 'USB Audio' }); on(CHROME, strict(DOCK.slice(1))); assert.deepEqual(await heard(), ['K20', 'USB Audio'], 'unplugged');
  on(CHROME, strict(DOCK, ['d1'])); assert.deepEqual(await heard(), ['K20', 'USB Audio'], 'taken');
  chooseMic(null); on(CHROME, strict([input('a', 'Built-in')])); assert.deepEqual(await heard(), ['Built-in', ''], 'a browser that has no word for the usual one');
  let n = 0; on(CHROME, { getUserMedia: async () => { n++; throw no('Permission denied'); } }); await assert.rejects(openMic({}), { name: 'NotAllowedError' }); assert.equal(n, 1, 'a No is not asked again');
});
test('a phone decides for itself, and names stay hidden until it was allowed', async () => {
  chooseMic({ id: 'd1', name: 'USB Audio' }); const asked: unknown[] = []; on(PHONE, strict(DOCK, [], asked)); await openMic({}); assert.deepEqual(asked, [undefined]); chooseMic(null);
  on(CHROME, { enumerateDevices: async () => [input('', '')] }); assert.deepEqual((await listMics()).list, [], 'no names before it was allowed'); assert.equal(micName('Jump Desktop Audio (Virtual)'), 'Jump Desktop Audio (Virtual)');
});

test('a recording without any sound says so and names the microphone; speech, or a browser not listening yet, never does', async () => {
  const start = async (peak: number, state = 'running') => {
    on(CHROME, { enumerateDevices: async () => DOCK, getUserMedia: async () => ({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{ label: 'USB Audio (17e9:6000)' }] }) });
    g.AudioContext = class { state = state; createAnalyser() { return { fftSize: 0, getByteTimeDomainData() {}, getFloatTimeDomainData(a: Float32Array) { a.fill(peak); } }; } createMediaStreamSource() { return { connect() {} }; } async close() {} };
    g.MediaRecorder = class { static isTypeSupported() { return true; } state = 'recording'; mimeType = 'audio/webm'; onstop: any; start() {} stop() { this.state = 'inactive'; this.onstop(); } };
    const r = (await record())!; assert.equal(r.mic, 'USB Audio'); assert.equal(r.silent(), false, 'not before it had time'); return r;
  };
  const all = [await start(0), await start(0.05), await start(0, 'suspended')]; await new Promise((ok) => setTimeout(ok, 2500)); const [none, voice, asleep] = await Promise.all(all.map(async (r) => [r.silent(), silentFrom(await r.stop())])); assert.deepEqual(none, [true, 'USB Audio']); assert.deepEqual(voice, [false, null]); assert.deepEqual(asleep, [false, null]);
});
