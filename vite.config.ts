import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths: works on GitHub Pages in any subfolder.
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      // the browser-free logic; screens, canvas drawing and audio are tried by playing the game
      include: ['src/core/**', 'src/content/validate.ts', 'src/engine/pitch.ts', 'src/engine/settings.ts'],
      reporter: ['text', 'html'],
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
  },
});
