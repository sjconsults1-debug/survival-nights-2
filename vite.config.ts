import { defineConfig } from 'vite';

// The sandbox serves the dev server through a proxied preview host
// (https://<port>-<sandbox-id>.e2b.app), so host checking must stay permissive.
export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
  build: {
    target: 'es2020',
  },
});
