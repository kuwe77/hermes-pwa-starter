/** Just enough browser to load screens in Node. Import it first; it also teaches Node to read .tsx files. */
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'rolldown/utils';

const fake: Record<string, string> = {
  dompurify: 'export default { addHook() {}, sanitize: (h) => h };',
  'react-dom': 'export const createPortal = (c) => c; export const flushSync = (f) => f();',
};
registerHooks({
  resolve: (s, c, next) => (/\.(css|webp)$/.test(s) ? { url: 'data:text/javascript,', shortCircuit: true } : fake[s] && c.parentURL?.includes('/src/') ? { url: `data:text/javascript,${encodeURIComponent(fake[s])}`, shortCircuit: true } : next(s, c)),
  load: (url, c, next) => (/\.css$/.test(url) ? { format: 'module', shortCircuit: true, source: '' } : url.endsWith('.tsx') ? { format: 'module', shortCircuit: true, source: transformSync(url, fs.readFileSync(fileURLToPath(url), 'utf8'), { lang: 'tsx', jsx: { runtime: 'automatic' } }).code } : next(url, c)),
});
const kept = new Map<string, string>(); const every = setInterval;
export const g = globalThis as any;
export const place = (path: string) => { const u = new URL(path, 'https://hermes.test'); Object.assign(g.location, { pathname: u.pathname, search: u.search }); };
const put = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
put('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
put('location', { pathname: '/', search: '' });
put('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
put('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {}, body: null, documentElement: { dataset: {}, style: { setProperty() {} } }, querySelectorAll: () => [] });
put('innerWidth', 393); put('innerHeight', 852);
put('addEventListener', () => {});
put('setInterval', (...a: Parameters<typeof every>) => { const t = every(...a); t.unref?.(); return t; });
