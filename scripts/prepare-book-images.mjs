import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

await mkdir('public/book/mobile', { recursive: true });
await mkdir('public/book/thumbnails', { recursive: true });
let cursor = 1;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (cursor <= 125) {
    const name = `page-${String(cursor++).padStart(3, '0')}`;
    const input = `public/book/${name}.jpg`;
    await sharp(input).resize({ height: 1000 }).webp({ quality: 84 }).toFile(`public/book/mobile/${name}.webp`);
    await sharp(input).resize({ width: 180 }).webp({ quality: 70 }).toFile(`public/book/thumbnails/${name}.webp`);
  }
}));
console.log('Prepared 125 mobile pages and 125 thumbnails; full-resolution pages retained for zoom.');
