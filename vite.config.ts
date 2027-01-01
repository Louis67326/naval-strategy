import { defineConfig } from 'vitest/config';

// Relative base so the build works under https://<user>.github.io/<repo>/.
export default defineConfig({
  base: './',
  test: { testTimeout: 30000 },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
