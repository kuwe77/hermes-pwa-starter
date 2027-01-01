import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
const api = `http://127.0.0.1:${process.env.HERMES_PWA_PORT || 9140}`;
/** Letters of other languages, plain fonts and picture formats a PDF may need. Each is fetched only when a file asks for it. The address holds the version, so a phone can keep them for good. */
function pdfParts(): Plugin {
  const from = path.join(import.meta.dirname, 'node_modules/pdfjs-dist'); const at = `assets/pdf-${JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8')).version}/`; const wanted = (d: string, f: string) => (d === 'wasm' ? f.endsWith('_nowasm_fallback.js') : !f.startsWith('LICENSE'));
  return {
    name: 'pdf-parts', config: () => ({ define: { __PDF__: JSON.stringify(`/${at}`) } }),
    generateBundle() { for (const d of ['cmaps', 'standard_fonts', 'wasm']) for (const f of fs.readdirSync(path.join(from, d))) if (wanted(d, f)) this.emitFile({ type: 'asset', fileName: `${at}${d}/${f}`, source: fs.readFileSync(path.join(from, d, f)) }); },
    configureServer(s) { s.middlewares.use(`/${at}`, (q, r, next) => { const f = path.join(from, path.normalize(`/${(q.url ?? '').split('?')[0]}`)); if (!fs.existsSync(f)) return next(); r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); fs.createReadStream(f).pipe(r); }); },
  };
}
export default defineConfig({
  plugins: [react(), pdfParts()],
  server: { port: 5199, strictPort: true, proxy: { '/api': api, '/share': api } },
  build: { target: 'safari18', chunkSizeWarningLimit: 900 },
});
