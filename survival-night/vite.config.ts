import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  server: { host: '0.0.0.0', port: 5175, strictPort: true, allowedHosts: true },
  preview: { host: '0.0.0.0', port: 4175, allowedHosts: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        // The original room-defence game stays at `/`.
        main: resolve(__dirname, 'index.html'),
        // SURVIVAL NIGHTS lives at `/nights.html` and bundles separately.
        nights: resolve(__dirname, 'nights.html'),
      },
    },
  },
});
