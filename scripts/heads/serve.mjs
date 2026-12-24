// The Common Room design's bot heads are drawn by our own code, not by a picture generator. To draw them again, or after adding one to heads.json:
//   node scripts/heads/serve.mjs     then open http://localhost:5197 and wait for "Done" (needs Python with Pillow)
// It writes src/designs/room/heads/<name>.webp. Pass another folder to put them somewhere else.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const here = import.meta.dirname; const out = process.argv[2] ?? path.join(here, '../../src/designs/room/heads'); fs.mkdirSync(out, { recursive: true });
const SAVE = "import sys; from PIL import Image; f, n = sys.argv[1], int(sys.argv[2]); Image.frombytes('RGBA', (n, n), open(f + '.raw', 'rb').read()).save(f + '.webp', quality=84, method=6)";
http.createServer((q, r) => {
  const [p, s = ''] = q.url.split('?');
  if (q.method === 'POST') { const parts = []; q.on('data', (x) => parts.push(x)); q.on('end', () => { const [name, n] = s.split('&'); if (!/^[a-z]+$/.test(name) || !/^\d+$/.test(n)) return r.writeHead(400).end(); const to = path.join(out, name); fs.writeFileSync(`${to}.raw`, Buffer.concat(parts)); try { execFileSync('python3', ['-c', SAVE, to, n]); r.end('ok'); } catch (e) { console.error(String(e)); r.writeHead(500).end(); } finally { fs.rmSync(`${to}.raw`, { force: true }); } }); return; }
  const f = p === '/' ? 'index.html' : p.slice(1); if (!['index.html', 'head.frag', 'heads.json'].includes(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.endsWith('html') ? 'text/html' : 'text/plain', 'cache-control': 'no-store' }).end(fs.readFileSync(path.join(here, f)));
}).listen(5197, '127.0.0.1', () => console.log('http://localhost:5197'));
