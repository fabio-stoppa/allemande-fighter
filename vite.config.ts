import { defineConfig, type Plugin } from 'vitest/config';
import { pwa } from './tools/vite-pwa.ts';

/**
 * Dev server only: reload the page when anything in public/ changes. The game fetches its content
 * (fighter/stage JSON, images, sounds, videos) at runtime, so Vite doesn't track those files and
 * would otherwise do nothing on a change. Debounced: a script that writes many files reloads once.
 */
function reloadOnPublicChange(): Plugin {
  return {
    name: 'reload-on-public-change',
    apply: 'serve',
    configureServer(server) {
      const publicDir = server.config.publicDir;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onChange = (file: string) => {
        if (!publicDir || !file.startsWith(publicDir)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          server.config.logger.info(`public/ changed, reloading the page`, { timestamp: true });
          server.ws.send({ type: 'full-reload' });
        }, 150);
      };
      server.watcher.on('change', onChange).on('add', onChange).on('unlink', onChange);
    },
  };
}

export default defineConfig({
  // Relative paths: works on GitHub Pages in any subfolder.
  base: './',
  plugins: [reloadOnPublicChange(), pwa()],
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
      include: ['src/core/**', 'src/content/validate.ts', 'src/engine/settings.ts'],
      reporter: ['text', 'html'],
      thresholds: { lines: 80, branches: 80, functions: 80, statements: 80 },
    },
  },
});
