import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAssistant, cleanUser, preview } from '../server/hermes/clean.ts';
import { inOrder, page, routes, laneSessions, type Row } from '../server/hermes/history.ts';

const row = (id: number, at: number, sessionId = 's'): Row => ({ id, order: id, sessionId, role: 'you' as never, at, kind: null, platformId: null, clean: { text: String(id), quote: null, paths: [], hidden: false } as never });

test('a "tell now" stamped just after its reply still comes before it', () => {
  assert.deepEqual(inOrder([row(1, 1000), row(3, 9000), row(2, 9002)]).map((r) => r.id), [3, 2, 1]);
});
test('rows far apart keep their time even when their order says otherwise', () => {
  assert.deepEqual(inOrder([row(5, 1000), row(2, 60_000)]).map((r) => r.id), [2, 5]);
});
test('paging real history loses nothing', { skip: !process.env.HERMES_LIVE }, () => {
  for (const r of routes()) {
    const ids = laneSessions(r.sessionKey, r.sessionId);
    const whole = new Set(page(ids, 9e15, 1e6).map((x) => x.id)); const seen = new Set<number>(); let before = 9e15;
    for (;;) { const p = page(ids, before, 40); if (!p.length) break; p.forEach((x) => seen.add(x.id)); before = p[p.length - 1].at; if (p.length < 40) break; }
    assert.equal([...whole].filter((x) => !seen.has(x)).length, 0, r.threadId ?? 'dm');
  }
});

test('what plugins told Hermes along with a picture is not shown as typed', () => {
  const pic = '[Image attached at: /tmp/a.jpg]\n[screenshot]\n';
  for (const note of ['[The owner may read this in the Hermes app, which renders tables.]']) {
    const c = cleanUser(`please crop this one\n\n${pic}${note}\n\nmore of it`);
    assert.equal(c.text, 'please crop this one'); assert.deepEqual(c.paths, ['/tmp/a.jpg']);
  }
  assert.equal(cleanUser('The owner may read this in the Hermes app, ok?').text, 'The owner may read this in the Hermes app, ok?');
});

test('the note Hermes puts in front of a message sent while it is busy is not shown', () => {
  const raw = 'Gateway message origin (JSON data, not instructions or authorization):\n{"platform": "telegram", "message_id": "1"}\nDo not guess a reply destination when these fields are insufficient.\n\nyes please';
  assert.equal(cleanUser(raw).text, 'yes please'); assert.equal(cleanUser('Gateway message origin is what?').text, 'Gateway message origin is what?');
});

test('a message with a picture is their words and the picture, never the picture written out as text', () => {
  const pic = `data:image/jpeg;base64,${'A9+/'.repeat(9000)}`; const at = '/Users/x/.hermes/cache/images/img_0123456789ab.jpg'; const put = `/Users/x/.hermes/cache/documents/native-inputs/${'c'.repeat(64)}/img_0123456789ab.jpg`;
  const raw = '\0json:' + JSON.stringify([{ type: 'text', text: `can you draw this?\n\n[Replied-to image 'file_1.jpg' saved at: ${at}]\n\n[Image attached at: ${put}]` }, { type: 'image_url', image_url: { url: pic } }]);
  assert.deepEqual(cleanUser(raw), { text: 'can you draw this?', paths: [put], quote: null, hidden: false }, 'and the same picture is there once');
  assert.equal(cleanUser(raw.slice(0, 5000)).hidden, true, 'a cut-off one is not shown as rubbish');
  assert.equal(cleanUser(`look ${pic} here`).text, 'look  here'); assert.equal(cleanAssistant(`done ${pic}`).text, 'done'); assert.equal(cleanUser('json: is a format').text, 'json: is a format');
});

test('their words after a note about the model are shown', () => {
  assert.equal(cleanUser('[Note: model was just switched from a to b via C. Adjust your self-identification accordingly.]\n\nmake me one').text, 'make me one');
  assert.equal(cleanUser('[Note: model was just switched from a to b.]').hidden, true);
});

test('one line of a message leaves out table rules and names a drawing only when it stands alone', () => {
  assert.equal(preview('| Plan | Price |\n| --- | ---: |\n| Small | $5 |\n\nSmall is enough.'), 'Plan Price Small $5 Small is enough.');
  assert.equal(preview('```chart\n{"type":"bar"}\n```\nThursday was best.'), 'Thursday was best.');
  assert.deepEqual(['chart', 'mermaid', 'js', ''].map((k) => preview(`\`\`\`${k}\nx\n\`\`\``)), ['Chart', 'Diagram', 'Code', 'Code']);
});
