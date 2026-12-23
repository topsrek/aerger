// Kleiner Webserver ohne Abhängigkeiten: liefert dist/ aus und /healthz für die Betriebsüberwachung.
// Alle Dateien (zusammen unter 1 MB) liegen samt gepackter Fassung im Speicher; ausgeliefert wird nur,
// was beim Start da war. Nach einem neuen Build also neu starten.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.wav': 'audio/wav', '.cur': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};
const packed = new Set(['.html', '.js', '.css', '.svg', '.webmanifest', '.json', '.wav', '.cur', '.ico']);

function cacheControl(path) {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';          // Name enthält den Hash
  if (path.startsWith('/sounds/') || path.startsWith('/cursors/')) return 'public, max-age=86400';   // von 1995, ändern sich nicht
  return 'no-cache';   // immer nachfragen, dank ETag meist nur ein 304
}

function load(root) {
  const files = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name), path = `/${relative(root, file).replaceAll('\\', '/')}`, ext = extname(file);
    const body = readFileSync(file);
    const bodies = { identity: body };
    if (packed.has(ext)) {
      for (const [name, data] of [['br', brotliCompressSync(body)], ['gzip', gzipSync(body, { level: 9 })]]) if (data.length < body.length) bodies[name] = data;
    }
    files.set(path, { bodies, type: types[ext] ?? 'application/octet-stream', etag: createHash('sha256').update(body).digest('base64url').slice(0, 20), cache: cacheControl(path) });
  }
  return files;
}

/** Beste vorhandene Packung, die der Browser versteht. */
function encodingFor(accept, bodies) {
  const accepted = new Set(accept.split(',').map(part => part.trim().split(';')).filter(([, q]) => !/^\s*q=0(\.0*)?$/.test(q ?? '')).map(([name]) => name.toLowerCase()));
  return ['br', 'gzip'].find(name => accepted.has(name) && bodies[name]) ?? 'identity';
}

export function createApp(root) {
  const files = load(root);
  if (!files.has('/index.html')) throw new Error(`${root} enthält keine index.html – vorher „npm run build“?`);
  return createServer((req, res) => {
    const fail = status => { res.writeHead(status, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end(); };
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); } catch { fail(400); return; }   // z. B. „/%“
    if (pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok'); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { fail(405); return; }
    // Unbekannte Adressen zeigen das Spiel. Fehlende Dateien aber nie als HTML ausliefern: ein Browser
    // mit älterer Seite würde das sonst als Programm speichern und bliebe weiß.
    const file = files.get(pathname) ?? (extname(pathname) || pathname.startsWith('/assets/') ? null : files.get('/index.html'));
    if (!file) { fail(404); return; }
    const encoding = encodingFor(String(req.headers['accept-encoding'] ?? ''), file.bodies);
    const etag = `"${file.etag}-${encoding}"`;
    const headers = { etag, 'cache-control': file.cache, vary: 'accept-encoding', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    if (String(req.headers['if-none-match'] ?? '').split(',').some(tag => tag.trim().replace(/^W\//, '') === etag)) { res.writeHead(304, headers).end(); return; }
    const body = file.bodies[encoding];
    if (encoding !== 'identity') headers['content-encoding'] = encoding;
    res.writeHead(200, { ...headers, 'content-type': file.type, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}

if (import.meta.main) {
  const server = createApp(fileURLToPath(new URL('../dist/', import.meta.url)));
  server.listen(Number(process.env.PORT ?? 8080), () => console.log(`Ärger läuft auf Port ${server.address().port}`));
  // Als erster Prozess im Container reagiert Node sonst nicht auf „docker stop“ (10 s Wartezeit je Deploy).
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 3000).unref(); });
}
