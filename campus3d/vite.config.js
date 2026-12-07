import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// base './' so the build works when published as a multi-file artifact (relative URLs only).
// Two pages: the campus viewer (index.html) and the 天母 visitor parking application (visitor.html).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist', target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 2000,
    rollupOptions: { input: { index: resolve(__dirname, 'index.html'), visitor: resolve(__dirname, 'visitor.html') } },
  },
});
