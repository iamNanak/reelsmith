import { defineConfig } from 'vite';
import { studioBridge } from './server/vite-plugin.js';

// Workspace packages resolve to their TypeScript source. The bridge (server/) runs inside the
// dev server, which listens on 127.0.0.1 only: the API reads and serves local files.
export default defineConfig({
  plugins: [studioBridge()],
  resolve: {
    conditions: ['@reelsmith/source', 'module', 'browser', 'development|production'],
  },
  server: {
    host: '127.0.0.1',
    port: 5199,
    strictPort: true,
    fs: { allow: ['../..'] },
  },
  preview: { host: '127.0.0.1' },
});
