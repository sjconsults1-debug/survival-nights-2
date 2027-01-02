import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Tests use Phaser's bundled ESM build. The unbundled `src/` entry that
      // Node resolution would pick pulls in the optional WebGL inspector and
      // expects a browser main loop we do not want during tests.
      // `fileURLToPath` (not `.pathname`) keeps this correct on Windows paths too.
      phaser: fileURLToPath(new URL('./node_modules/phaser/dist/phaser.esm.js', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The headless campaign suites simulate whole 15-night runs and boot real
    // Phaser scenes; on a small CI/Codespace box those need far more than the
    // default 5 s. Per-test timeouts can still be tighter where it matters.
    testTimeout: 60000,
    hookTimeout: 60000,
    teardownTimeout: 30000,
  },
});
