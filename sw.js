const CACHE_NAME = 'chitayko-v38';
const ROOT = self.registration.scope;
const SHELL = new URL('index.html', ROOT).href;
const STATIC_ASSETS = [
    './',
    'index.html',
    'book-tools.js?v=38',
    'reading-tools.js?v=38',
    'library-storage.js?v=38',
    'library-insights.js?v=38',
    'library-extras.js?v=38',
    'library-protection.js?v=38',
    'catalog.js?v=38',
    'reading-life.js?v=38',
    'sharing.js?v=38',
    'safe-export.js?v=38',
    'integrity.js?v=38',
    'discovery.js?v=38',
    'reader-plus.js?v=38',
    'cover-search.js?v=38',
    'app.js?v=38',
    'library.css?v=38',
    'utilities.css?v=38',
    'manifest.json?v=38',
    'cover.svg',
    'icon-192.png'
].map(path => new URL(path, ROOT).href);
const DEPENDENCIES = [
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.1.5/jszip.min.js',
    'https://cdn.jsdelivr.net/npm/epubjs/dist/epub.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/hammer.js/2.0.8/hammer.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/localforage/1.10.0/localforage.min.js',
    'https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js',
    'https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js',
    'https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore-compat.js'
];

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(STATIC_ASSETS);
        await Promise.all(DEPENDENCIES.map(async url => {
            try { await cache.add(url); }
            catch (error) {
                const previous = await caches.match(url);
                if (previous) await cache.put(url, previous);
                else if (url.includes('firebasejs/') || url.includes('localforage/')) throw error;
            }
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(names =>
        Promise.all(names.filter(name => name.startsWith('chitayko-') && name !== CACHE_NAME)
            .map(name => caches.delete(name)))
    ).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
    const {request} = event;
    if (request.method !== 'GET') return;

    // OAuth callbacks must never use the app shell or an offline fallback.
    const url = new URL(request.url);
    if (url.origin === self.location.origin && url.pathname.startsWith('/__/auth/')) return;

    if (request.mode === 'navigate' && request.url.startsWith(ROOT)) {
        event.respondWith((async () => {
            try {
                const response=await fetch(request);
                if(response.status<500)return response;
                return (await caches.open(CACHE_NAME)).match(SHELL).then(cached=>cached||response);
            } catch {
                return (await caches.open(CACHE_NAME)).match(SHELL);
            }
        })());
        return;
    }

    const readerDependency = request.destination === 'script' &&
        ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com'].includes(url.hostname);
    const recognitionAsset = request.url.startsWith(new URL('ocr/',ROOT).href);
    if (!recognitionAsset && !STATIC_ASSETS.includes(request.url) && !DEPENDENCIES.includes(request.url) && !readerDependency) return;
    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') await cache.put(request, response.clone()).catch(() => {});
        return response;
    })());
});
