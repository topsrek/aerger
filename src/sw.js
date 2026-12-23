// Offline-Betrieb. Beim Bauen setzt vite.config.ts Fassung und Dateiliste ein und legt die Datei als
// dist/sw.js ab. Jede Fassung wird vollständig in einen eigenen Cache geladen, bevor sie gilt: Seite
// und Programm passen so immer zusammen, und das Spiel startet ohne auf das Netz zu warten.
// Alle Pfade relativ zum Ort dieser Datei, damit das Spiel auch in einem Unterverzeichnis läuft.
const PREFIX = 'aerger-';
const CACHE = PREFIX + '__VERSION__';
const FILES = __FILES__;
const BASE = new URL('./', self.location.href).pathname;

async function store(cache, path) {
  // Gehashte Dateien ändern sich nie; alles andere am HTTP-Cache vorbei neu prüfen.
  const response = await fetch(new Request(path, { cache: path.startsWith('./assets/') ? 'default' : 'no-cache' }));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  if (path === './') {
    // Mitten in einer Veröffentlichung kann noch die alte Seite kommen: dann beim nächsten Besuch erneut.
    const assets = (await response.clone().text()).match(/assets\/[^"']+/g) ?? [];
    if (!assets.every(a => FILES.includes(`./${a}`))) throw new Error('Seite und Programm passen nicht zusammen.');
  }
  await cache.put(path, response);
}

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try { await Promise.all(FILES.map(path => store(cache, path))); } catch (error) { await caches.delete(CACHE); throw error; }
  })());
});
self.addEventListener('activate', e => {
  // Nur eigene Caches aufräumen: auf github.io teilen sich mehrere Projekte denselben Ursprung.
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  const path = `./${url.pathname.slice(BASE.length)}`;
  const file = path === './index.html' ? './' : path;
  if (!FILES.includes(file)) return;   // z. B. /healthz: geht wie gewohnt ans Netz
  e.respondWith((async () => (await (await caches.open(CACHE)).match(file, { ignoreVary: true })) ?? fetch(e.request))());
});
