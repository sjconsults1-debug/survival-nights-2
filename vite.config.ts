import { defineConfig, type Plugin } from 'vite';

/**
 * This config belongs to the ORIGINAL root prototype (`src/` + `index.html`).
 *
 * The shipped game lives in `survival-night/` and has its own dev server. If
 * someone starts this server and opens `/survival-night/`, Vite would try to
 * transform that app's sources with this project's dependencies and fail with
 * "Failed to resolve import phaser". Answer with the correct command instead of
 * a broken page.
 */
function appFolderGuard(): Plugin {
  const prefix = '/survival-night';
  return {
    name: 'app-folder-guard',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !(req.url === prefix || req.url.startsWith(`${prefix}/`))) {
          next();
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(
          `<!doctype html><meta charset="utf-8"><title>Wrong dev server</title>` +
            `<body style="font:16px/1.6 system-ui;background:#0b0d12;color:#e8edf5;padding:48px">` +
            `<h1>The game is served from its own dev server</h1>` +
            `<p><code>survival-night/</code> is a separate app with its own dependencies (Phaser).</p>` +
            `<p>Run <code>npm run dev</code> in the repository root — it forwards to ` +
            `<code>survival-night</code> on <strong>http://localhost:5175/</strong>.</p>` +
            `<p>The command you ran here (<code>vite</code> at the root) serves the older 2D ` +
            `prototype on port 5173.</p></body>`,
        );
      });
    },
  };
}

// The sandbox serves the dev server through a proxied preview host
// (https://<port>-<sandbox-id>.e2b.app), so host checking must stay permissive.
export default defineConfig({
  plugins: [appFolderGuard()],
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
