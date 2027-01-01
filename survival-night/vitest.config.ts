import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Tests use Phaser's bundled ESM build. The unbundled `src/` entry that
      // Node resolution would pick pulls in the optional WebGL inspector and
      // expects a browser main loop we do not want during tests.
      phaser: new URL('./node_modules/phaser/dist/phaser.esm.js', import.meta.url).pathname,
    },
  },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 30000 },
});
