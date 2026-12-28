import './browser.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup as draw } from 'react-dom/server';
const { levelName, maker, services, spoken } = await import('../src/ui/Models.tsx'); const { Stack } = await import('../src/ui/Stack.tsx');
const m = (provider: string, name: string, ...l: string[]) => l.map((model) => ({ model, provider, name, label: `${model} (${name})` }));

test('a model is called by its name, and twins stay apart', () => {
  assert.deepEqual(spoken('claude-opus-5-6'), { name: 'Opus 5.6', tag: '' }); assert.deepEqual(spoken('claude-opus-5-6[1m]'), { name: 'Opus 5.6', tag: '1M' }); assert.deepEqual(spoken('claude-fable-5'), { name: 'Fable 5', tag: '' });
  assert.deepEqual(spoken('claude-haiku-4-5-20251001'), { name: 'Haiku 4.5', tag: '20251001' }); assert.deepEqual(spoken('gpt-6.3-astra-900k'), { name: 'gpt-6.3-astra', tag: '900K' }); assert.deepEqual(spoken('some-lab/model-7b'), { name: 'model-7b', tag: '' });
});
test('models stand under their service, with a short name unless two would read the same', () => {
  const g = services([...m('openai-codex', 'ChatGPT or Codex Subscription', 'gpt-a', 'gpt-b'), ...m('claude-subscription-x', 'Claude Code (subscription)', 'claude-opus-5-6'), ...m('zai', 'Z.AI / GLM', 'glm-5')]);
  assert.deepEqual(g.map((x) => [x.name, x.models.length]), [['ChatGPT', 2], ['Claude Code', 1], ['Z.AI', 1]]);
  assert.deepEqual(services([...m('a', 'Lab (key)', 'x'), ...m('b', 'Lab (plan)', 'x')]).map((x) => x.name), ['Lab (key)', 'Lab (plan)']);
});
test('a thinking level has a plain name, and a short one for the phone', () => {
  assert.deepEqual(['none', 'medium', 'xhigh', 'new'].map((l) => [levelName(l), levelName(l, true)]), [['Off', 'Off'], ['Medium', 'Med'], ['Extra high', 'Extra'], ['new', 'new']]);
});
test('each service has its own mark, and an unknown one none', () => {
  assert.deepEqual([maker({ model: 'gpt-6.3-astra' }), maker({ provider: 'openai-codex' }), maker({ provider: 'anthropic' }), maker({ provider: 'openrouter', model: 'claude-opus-5-6' }), maker({ provider: 'deepseek' }), maker({ provider: 'zai', model: 'glm-5' })], ['ChatGPT', 'ChatGPT', 'Claude', 'OpenRouter', 'DeepSeek', '']);
});
test('a chat opened straight from an alert does not draw the list behind it', () => {
  const page = (wide: boolean, chat: string | null) => draw(h(Stack, { wide, chat, list: 'LIST', beside: 'SIDE', rest: 'REST' }));
  assert.equal(page(false, 'CHAT'), 'CHAT'); assert.equal(page(false, null), '<div class="base">LIST</div>'); assert.equal(page(true, 'CHAT'), 'SIDECHAT'); assert.equal(page(true, null), 'SIDEREST');
});
