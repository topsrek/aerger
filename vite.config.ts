/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';

/** Schreibt dist/sw.js mit der Liste aller gebauten Dateien; die Fassung ist deren gemeinsamer Hash. */
function serviceWorker(): Plugin {
  let out = '';
  return {
    name: 'aerger-service-worker',
    apply: 'build',
    configResolved(config) { out = join(config.root, config.build.outDir); },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(out.length + 1).replaceAll('\\', '/'))
        // .woff ist nur der Ersatz für Browser ohne .woff2 – die haben auch keinen Service Worker.
        .filter(f => f !== 'sw.js' && !f.endsWith('.woff')).sort();
      const template = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const paths = files.map(f => f === 'index.html' ? './' : `./${f}`);
      writeFileSync(join(out, 'sw.js'), template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(paths)));
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [preact(), serviceWorker()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { include: ['test/**/*.test.ts'], exclude: ['test/**/*.bench.test.ts'], testTimeout: 60_000 },
});
