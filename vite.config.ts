import { defineConfig } from 'vite';

export default defineConfig({
  // Caminhos relativos: funciona no GitHub Pages em qualquer subpasta.
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
});
