import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths: works on GitHub Pages in any subfolder.
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
