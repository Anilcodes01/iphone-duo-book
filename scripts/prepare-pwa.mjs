import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(path.join(directory, entry.name)) : path.join(directory, entry.name)))).flat();
}
const staticFiles = (await files('.next/static')).filter(file => !file.endsWith('.map')).sort();
const publicFiles = [...await files('public/book'), ...await files('public/icons'), 'public/audio/page-turn-tight.wav', 'public/audio/cover-open.wav'].sort();
const hash = createHash('sha256');
for (const file of [...staticFiles, ...publicFiles, '.next/server/app/index.html', '.next/server/app/manifest.webmanifest.body']) {
  hash.update(file); hash.update(await readFile(file));
}
const assets = ['/', '/manifest.webmanifest', ...staticFiles.map(file => '/_next/static/' + file.slice('.next/static/'.length)), ...publicFiles.map(file => '/' + file.slice('public/'.length))];
const template = await readFile('scripts/service-worker.js', 'utf8');
await writeFile('public/sw.js', template.replace('__VERSION__', hash.digest('hex').slice(0, 16)).replace('__ASSETS__', JSON.stringify(assets)));
console.log(`Prepared offline book: ${assets.length} assets, including all 125 pages.`);
