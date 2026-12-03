import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const handlers = new Map();
const stores = new Map([['jane-book-old', new Map()]]);
let offline = false;
const cacheStorage = {
  keys: async () => [...stores.keys()],
  delete: async key => stores.delete(key),
  open: async key => {
    if (!stores.has(key)) stores.set(key, new Map());
    const data = stores.get(key);
    return { put: async (key, response) => data.set(key, response.clone()), match: async key => data.get(key)?.clone() };
  },
};
const origin = 'https://reader.test';
class LocalRequest extends Request { constructor(url, options) { super(new URL(url, origin), options); } }
vm.runInNewContext(await readFile('public/sw.js', 'utf8'), {
  self: { location: { origin }, clients: { claim: async () => {} }, addEventListener: (name, handler) => handlers.set(name, handler) },
  caches: cacheStorage, Request: LocalRequest, Response, URL,
  fetch: async request => {
    if (offline) throw new Error('offline');
    const pathname = new URL(typeof request === 'string' ? request : request.url, origin).pathname;
    if (pathname !== '/' && pathname !== '/manifest.webmanifest') {
      await access(pathname.startsWith('/_next/static/') ? '.next/static/' + pathname.slice('/_next/static/'.length) : 'public' + pathname);
    }
    return new Response(pathname === '/' ? '<html>offline book</html>' : pathname);
  },
});
let finished;
handlers.get('install')({ waitUntil: promise => { finished = promise; } });
await finished;
handlers.get('activate')({ waitUntil: promise => { finished = promise; } });
await finished;
assert.equal(stores.has('jane-book-old'), false);
const cache = [...stores.values()][0];
assert.equal([...cache.keys()].filter(key => key.startsWith('/book/page-')).length, 125);
offline = true;
async function request(pathname, mode = 'cors', headers = new Headers()) {
  let response;
  handlers.get('fetch')({ request: { url: origin + pathname, method: 'GET', mode, headers }, respondWith: promise => { response = promise; } });
  return response;
}
assert.match(await (await request('/', 'navigate')).text(), /offline book/);
assert.equal(await (await request('/book/page-125.jpg')).text(), '/book/page-125.jpg');
assert.equal(await (await request('/audio/page-turn-tight.wav')).text(), '/audio/page-turn-tight.wav');
assert.equal(await request('/?_rsc=test'), undefined);
const manifest = JSON.parse(await readFile('.next/server/app/manifest.webmanifest.body', 'utf8'));
assert.equal(manifest.display, 'standalone');
assert.equal(manifest.start_url, '/');
for (const icon of manifest.icons) await access('public' + icon.src);
console.log('PWA checks passed: complete download, offline shell/pages/audio, cache cleanup, RSC exclusion and install manifest.');
