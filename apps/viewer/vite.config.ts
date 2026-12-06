import { defineConfig } from 'vite';

// Resolve workspace packages to their TypeScript source so schema edits hot-reload here.
export default defineConfig({
  resolve: {
    conditions: ['@reelsmith/source', 'module', 'browser', 'development|production'],
  },
  server: {
    fs: { allow: ['../..'] },
  },
});
