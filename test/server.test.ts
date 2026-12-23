// Webserver: Packen, Zwischenspeichern, Fehlerfälle.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/server.mjs';

const script = 'console.log("ärger");'.repeat(200);
let root: string, server: Server;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'aerger-'));
  mkdirSync(join(root, 'assets')); mkdirSync(join(root, 'sounds'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Spiel</title>');
  writeFileSync(join(root, 'assets/app-1.js'), script);
  writeFileSync(join(root, 'sounds/1.wav'), Buffer.alloc(4000));
  server = createApp(root);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
});
afterAll(() => { server.close(); rmSync(root, { recursive: true }); });

/** Roh über node:http, damit Pfade unverändert ankommen und nichts entpackt wird. */
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; headers: IncomingMessage['headers']; length: number; text: string }>((done, fail) => {
  request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, headers, method }, res => {
    const parts: Buffer[] = [];
    res.on('data', d => parts.push(d)).on('end', () => { const body = Buffer.concat(parts); done({ status: res.statusCode!, headers: res.headers, length: body.length, text: body.toString() }); });
  }).on('error', fail).end();
});

describe('Webserver', () => {
  it('packt Text und beachtet, was der Browser versteht', async () => {
    const plain = await get('/assets/app-1.js'), br = await get('/assets/app-1.js', { 'accept-encoding': 'gzip, br' });
    expect([plain.headers['content-encoding'], plain.text]).toEqual([undefined, script]);
    expect(br.headers['content-encoding']).toBe('br');
    expect(br.length).toBeLessThan(plain.length / 5);
    expect((await get('/assets/app-1.js', { 'accept-encoding': 'br;q=0, gzip' })).headers['content-encoding']).toBe('gzip');
  });

  it('antwortet auf Unverändertes mit 304', async () => {
    const first = await get('/');
    expect(first.headers['cache-control']).toBe('no-cache');
    const again = await get('/', { 'if-none-match': first.headers.etag! });
    expect([again.status, again.length]).toEqual([304, 0]);
    expect((await get('/', { 'if-none-match': '"alt"' })).status).toBe(200);
  });

  it('liefert fehlende Dateien nie als HTML aus, unbekannte Adressen als Spiel', async () => {
    const missing = await get('/assets/app-0.js');
    expect([missing.status, missing.headers['cache-control']]).toEqual([404, 'no-store']);
    expect((await get('/sounds/99.wav')).status).toBe(404);
    expect((await get('/irgendwas')).text).toContain('Spiel');
  });

  it('übersteht seltsame Anfragen', async () => {
    expect((await get('/%')).status).toBe(400);
    expect((await get('/../../package.json')).status).toBe(404);
    expect((await get('/..%2f..%2fpackage.json')).status).toBe(404);
    expect((await get('/', {}, 'POST')).status).toBe(405);
    const head = await get('/sounds/1.wav', {}, 'HEAD');
    expect([head.status, head.length, head.headers['content-length']]).toEqual([200, 0, '4000']);
    expect((await get('/healthz')).text).toBe('ok');
  });

  it('sagt deutlich, wenn der Build fehlt', () => { expect(() => createApp(join(root, 'sounds'))).toThrow('npm run build'); });
});
