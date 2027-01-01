import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes the service worker that lets the game start without a connection. It knows every file of this build by name. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_options, bundle) {
      const extra = readdirSync('public');
      const hash = createHash('sha256');
      for (const name of Object.keys(bundle).sort()) hash.update(name);
      hash.update(readFileSync('index.html'));
      for (const name of extra) hash.update(readFileSync(`public/${name}`));
      const source = readFileSync('src/offline/worker.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__FILES__', JSON.stringify(['./', ...Object.keys(bundle).filter((n) => n !== 'index.html'), ...extra]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Relative base so the build works under https://<user>.github.io/<repo>/.
export default defineConfig({
  base: './',
  plugins: [offline()],
  define: { __BUILT__: JSON.stringify(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`) },
  // Hours of sailing take a while on GitHub's machines, whose speed varies. A failed test there stops publishing.
  test: { testTimeout: 240000 },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
