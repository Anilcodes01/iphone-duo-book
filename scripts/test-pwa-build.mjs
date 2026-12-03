import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const fixture = await mkdtemp(path.join(tmpdir(), 'book-pwa-build-'));
const generator = path.resolve('scripts/prepare-pwa.mjs');
try {
  // Deliberately omit .next/server: deployment adapters may move these files.
  for (const directory of ['.next/static/chunks', 'public/book', 'public/icons', 'public/audio', 'app', 'scripts']) {
    await mkdir(path.join(fixture, directory), { recursive: true });
  }
  for (const file of ['.next/static/chunks/reader.js', 'public/book/page-001.jpg', 'public/icons/book-192.png', 'public/audio/page-turn-tight.wav', 'public/audio/cover-open.wav', 'app/page.tsx', 'app/manifest.ts']) {
    await writeFile(path.join(fixture, file), file);
  }
  await copyFile('scripts/service-worker.js', path.join(fixture, 'scripts/service-worker.js'));
  const generate = async () => {
    execFileSync(process.execPath, [generator], { cwd: fixture });
    return readFile(path.join(fixture, 'public/sw.js'), 'utf8');
  };
  const initial = await generate();
  assert.ok(initial.includes('/_next/static/chunks/reader.js'));
  assert.ok(!initial.includes('__VERSION__'));
  assert.equal(await generate(), initial, 'identical builds have a stable cache version');
  await writeFile(path.join(fixture, 'app/page.tsx'), 'updated shell');
  const updated = await generate();
  assert.notEqual(updated, initial, 'shell changes invalidate the offline cache');
  await writeFile(path.join(fixture, 'scripts/service-worker.js'), (await readFile(path.join(fixture, 'scripts/service-worker.js'), 'utf8')) + '\n// updated worker');
  assert.notEqual(await generate(), updated, 'worker changes invalidate the offline cache');
  console.log('PWA build regression passed without internal HTML/manifest files.');
} finally {
  await rm(fixture, { recursive: true, force: true });
}
