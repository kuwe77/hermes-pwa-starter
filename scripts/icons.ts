/** Draws the app icons from the same light as the app itself: `node scripts/icons.ts`. */
import sharp from 'sharp';
import { paint, rgb } from '../src/lib/light.ts';

const S = 1024;
async function icon(file: string, size: number, r: number) {
  const data = new Uint8ClampedArray(S * S * 4);
  // `full` is stretched so the tile only shows the deep upper part of the sky.
  paint(data, { width: S, height: S, full: S * 4.6, scale: 1, theme: 'light', sun: rgb([0.985, 0.018, 88]), cx: S / 2, cy: S / 2, r: S * r, flute: S / 17 });
  await sharp(Buffer.from(data.buffer), { raw: { width: S, height: S, channels: 4 } }).removeAlpha().resize(size, size, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toFile(`public/icons/${file}`);
}
await icon('apple-touch-icon.png', 180, 0.31); await icon('icon-192.png', 192, 0.31); await icon('icon-512.png', 512, 0.31); await icon('icon-maskable-512.png', 512, 0.25);
// Android shows this one as a plain white shape: the five strokes.
await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 28 28" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M4 11.2v5.6M9 6.6v14.8M14 4.4v19.2M19 6.6v14.8M24 11.2v5.6"/></svg>')).png().toFile('public/icons/badge-96.png');
