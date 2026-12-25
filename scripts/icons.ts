/** Draws the app icons: the Common Room head on the app's own night, looking up at you. `node scripts/icons.ts`. */
import path from 'node:path';
import sharp from 'sharp';

// The clay comes from scripts/heads/icon.webp, the "hermes" head of head.frag drawn at ?only=hermes&size=1024. The eyes are drawn here, a little larger than in the app, so they still read on a home screen.
const HEAD = path.join(import.meta.dirname, 'heads/icon.webp'); const NIGHT = '#07070d';
const svg = (size: number, box: string, inside: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${box}">${inside}</svg>`);
const eye = (x: number, y: number) => `<ellipse cx="${x}" cy="${y}" rx="6.3" ry="6.6" fill="#f4f4f6"/><ellipse cx="${x - 0.7}" cy="${y + 3}" rx="4.6" ry="3.2" fill="#c9c9d1" opacity="0.5"/><circle cx="${x + 2.7}" cy="${y - 2}" r="3.6" fill="#050507"/>`;
/** `wide` is how much of the icon the head fills. Its middle is not the middle of its picture, so it is moved there. */
async function icon(file: string, size: number, wide: number) {
  const S = 1024; const at = Math.round((S * wide) / 0.881); const left = Math.round(S / 2 - at * 0.503); const top = Math.round(S / 2 - at * 0.528);
  const clay = await sharp(HEAD).resize(at, at).composite([{ input: svg(at, '0 0 100 100', eye(47.6, 61.4) + eye(72.2, 58)) }]).png().toBuffer();
  const whole = await sharp({ create: { width: S, height: S, channels: 3, background: NIGHT } }).composite([{ input: clay, left, top }]).png().toBuffer();
  await sharp(whole).resize(size, size, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toFile(`public/icons/${file}`);
}
await icon('apple-touch-icon.png', 180, 0.84); await icon('icon-192.png', 192, 0.84); await icon('icon-512.png', 512, 0.84); await icon('icon-maskable-512.png', 512, 0.66);
// Android shows this one as a plain white shape: the wing from the top of the chat list.
await sharp(svg(96, '-6 -16 69 69', '<path fill="#fff" d="M0 0C5 4.2 10 5 16 5H40C50 5 57 12 57 21S50 37 40 37H31C27 37 25 34.5 25 31H37.5a2 2 0 0 0 0-4H22C17.5 27 14 24.5 12.5 20.5H37.5a2 2 0 0 0 0-4H17C8 16.5 2 10 0 0Z"/>')).png().toFile('public/icons/badge-96.png');
