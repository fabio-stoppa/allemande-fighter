// Vite plugin: makes the built site an installable, offline-capable app (PWA).
// - builds src/sw/worker.ts to sw.js, with the list of every file the site serves and its hash
//   (the worker caches by hash, so a new version downloads only what changed);
// - writes manifest.webmanifest.
// The icons are files in public/icons/ (tools/make_icons.sh draws them from public/favicon.svg).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';
import type { OfflineManifest } from '../src/sw/cache.ts';

const SW_ENTRY = 'src/sw/worker.ts';
const PLACEHOLDER = '__SW_MANIFEST__';

/** The web app manifest; text the player sees (name, description) stays in Portuguese. */
export function webManifest(description: string): Record<string, unknown> {
  return {
    name: 'Allemande Fighter',
    short_name: 'Allemande',
    description,
    lang: 'pt-BR',
    start_url: './',
    scope: './',
    display: 'fullscreen',
    orientation: 'landscape',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

const hashOf = (bytes: string | Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

/** Every file under `dir`, relative to it with forward slashes; dotfiles (.gitkeep, .nojekyll) left out. */
function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(d => d.isFile() && !d.name.startsWith('.'))
    .map(d => relative(dir, join(d.parentPath, d.name)).split(sep).join('/'));
}

export function pwa(): Plugin {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { description: string };
  const manifestJson = JSON.stringify(webManifest(pkg.description), null, 2);
  let publicDir = '';
  return {
    name: 'allemande-pwa',
    // after Vite's own plugins have put index.html and the CSS into the bundle
    enforce: 'post',
    config(_, env) {
      if (env.command !== 'build') return;
      return {
        build: {
          rollupOptions: {
            input: { index: 'index.html', sw: SW_ENTRY },
            output: { entryFileNames: chunk => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
          },
        },
      };
    },
    configResolved(config) {
      publicDir = config.publicDir;
    },
    // `npm run dev`: serve the manifest too, so index.html's link doesn't 404 (there's no worker there)
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/manifest.webmanifest') return next();
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(manifestJson);
      });
    },
    generateBundle(_, bundle) {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifestJson });
      const sw = bundle['sw.js'];
      if (sw?.type !== 'chunk') return this.error('sw.js was not built');
      if (sw.imports.length || sw.exports.length)
        return this.error('sw.js must be one plain script: the worker shares a module with the page');
      const files: Record<string, string> = {};
      for (const rel of filesIn(publicDir)) files[rel] = hashOf(readFileSync(join(publicDir, rel)));
      for (const out of Object.values(bundle)) {
        if (out.fileName === 'sw.js') continue;
        files[out.fileName] = hashOf(out.type === 'chunk' ? out.code : out.source);
      }
      const shell = Object.keys(files).filter(
        f => f === 'index.html' || f === 'manifest.webmanifest' || /^assets\/.*\.(js|css)$/.test(f),
      );
      const manifest: OfflineManifest = { files, shell };
      if (!sw.code.includes(PLACEHOLDER)) return this.error(`sw.js lost the ${PLACEHOLDER} placeholder`);
      sw.code = sw.code.replace(PLACEHOLDER, JSON.stringify(manifest));
    },
  };
}
