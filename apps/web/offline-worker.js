// Replaced by the web build with hashes of the actual release files.
const assets = __ASSET_DIGESTS__;
const scope = self.registration.scope;
const prefix = 'echodrop-shell:' + encodeURIComponent(scope) + ':';
const cacheName = prefix + '__RELEASE__';
const files = new Map(Object.entries(assets).map(([path, digest]) => [new URL(path, scope).href, digest]));
const index = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // addAll commits the batch only after every integrity-checked response succeeds.
    await cache.addAll(Array.from(files, ([url, integrity]) => new Request(url, {
      integrity, credentials: 'omit', redirect: 'error', cache: 'reload', mode: 'same-origin'
    })));
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
// Explicit, one-use downloads from a controlled page. Bytes never enter the shell cache.
const downloads = new Map();
self.addEventListener('message', event => {
  const {type, stream, name, size} = event.data ?? {};
  if (type !== 'omnidrop-download' || !event.ports[0] || !event.source?.id ||
      !(stream instanceof ReadableStream) || typeof name !== 'string' || name.length > 160 ||
      !Number.isSafeInteger(size) || size < 0 || size > 1024 ** 3) return;
  const path = new URL('omnidrop-save/' + crypto.randomUUID(), scope).href;
  downloads.set(path, {client:event.source.id, stream, name, size});
  setTimeout(()=>{
    if(downloads.delete(path))stream.cancel().catch(()=>{});
  },15000);
  event.ports[0].postMessage(path);
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('authorization') || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.href.startsWith(new URL('omnidrop-save/',scope).href)) {
    const download=downloads.get(url.href);
    // Navigation downloads may omit clientId. In that case require a same-origin
    // iframe navigation carrying the private one-use URL issued to the source page.
    const fromFrame=!event.clientId && req.mode==='navigate' && req.destination==='iframe' &&
      req.referrer.startsWith(self.location.origin+'/');
    if(!download || (event.clientId!==download.client && !fromFrame)){event.respondWith(Response.error());return;}
    downloads.delete(url.href);
    const name=encodeURIComponent(download.name).replace(/'/g,'%27');
    event.respondWith(new Response(download.stream,{headers:{'Cache-Control':'no-store',
      'Content-Type':'application/octet-stream','Content-Length':String(download.size),
      'Content-Disposition':"attachment; filename*=UTF-8''"+name,'X-Content-Type-Options':'nosniff'}}));
    return;
  }
  if (req.cache === 'no-store' && req.mode !== 'navigate') return;
  if (req.mode === 'navigate') url.hash = '';
  const key = req.mode === 'navigate' && url.href === scope ? index : url.href;
  if (!files.has(key)) return;
  event.respondWith((async () => {
    const cached = await (await caches.open(cacheName)).match(key);
    return cached ?? Response.error();
  })());
});
