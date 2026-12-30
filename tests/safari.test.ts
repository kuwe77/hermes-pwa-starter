import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
const css = (dir: string): string[] => fs.readdirSync(new URL(dir, import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith('.css')).map((f) => `${dir}${f}`);
const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');

test('no motion uses linear() with points: Safari then moves every step on the page\'s own thread, and it stutters', () => {
  for (const f of css('../src/')) assert.doesNotMatch(read(f).replace(/\/\*[\s\S]*?\*\//g, ''), /[\s,:]linear\(\s*[\d.]/, f);
});
test('a picture in the viewer has no frame: Safari can then put it on screen as it is, and a pinch only moves it', () => {
  for (const f of css('../src/')) for (const m of read(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]*\.zoom > (?:img|\*)[^{]*)\{([^{}]*)\}/g)) assert.doesNotMatch(m[2], /border|shadow|filter|background/, `${f}: ${m[1].trim()}`);
});
