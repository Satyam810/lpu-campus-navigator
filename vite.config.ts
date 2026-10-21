import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * MapLibre ships as three ES modules: main, worker, and the large core both of
 * them import. Bundling copies that core into the map chunk AND the worker, so
 * phones downloaded it twice. Served as-is (versioned folder, immutable cache),
 * the core is fetched once and shared. Loaded by src/features/map/maplibre-loader.ts.
 */
const MAPLIBRE_VERSION = (
  JSON.parse(readFileSync('node_modules/maplibre-gl/package.json', 'utf8')) as { version: string }
).version;
const MAPLIBRE_DIR = `assets/vendor/maplibre-${MAPLIBRE_VERSION}/`;
const MAPLIBRE_FILES = ['maplibre-gl.mjs', 'maplibre-gl-shared.mjs', 'maplibre-gl-worker.mjs'];
/** The files as shipped, minus the source-map comment (the maps are not copied). */
const vendorSource = (file: string) =>
  readFileSync(`node_modules/maplibre-gl/dist/${file}`, 'utf8').replace(
    /\n\/\/# sourceMappingURL=\S+\s*$/,
    '\n',
  );
/** Screens that show the map: their code starts downloading as soon as the HTML arrives. */
const MAP_PATHS = ['/prototype', '/kit'];

/** Runs inline in index.html (serialised as source): plain old JavaScript only. */
function preloadMapScreen(
  paths: string[],
  modules: string[],
  styles: string[],
  vendor: string[],
  worker: string,
) {
  let p = location.pathname;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (paths.indexOf(p) < 0) return;
  const add = (rel: string, href: string, as: string) => {
    const link = document.createElement('link');
    link.rel = rel;
    link.href = href;
    if (as) link.as = as;
    if (as === 'style') link.crossOrigin = 'anonymous'; // matches the stylesheet Vite adds later
    document.head.appendChild(link);
  };
  modules.forEach((u) => add('modulepreload', u, ''));
  styles.forEach((u) => add('preload', u, 'style'));
  // The map library: download into the HTTP cache now (low priority, no compiling
  // yet, so drawing the screen is not slowed down); it is imported a moment later.
  for (const u of [...vendor, worker])
    fetch(u, { priority: 'low' } as RequestInit).catch(() => undefined);
}

function vendorMapLibre(): Plugin {
  return {
    name: 'vendor-maplibre',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = MAPLIBRE_FILES.find((f) => req.url === `/${MAPLIBRE_DIR}${f}`);
        if (!file) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.end(vendorSource(file));
      });
    },
    generateBundle() {
      for (const file of MAPLIBRE_FILES)
        this.emitFile({
          type: 'asset',
          fileName: `${MAPLIBRE_DIR}${file}`,
          source: vendorSource(file),
        });
    },
    // A tiny inline script: on a map screen, fetch the screen's code and
    // styles at once, and the big map library alongside at low priority.
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const modules: string[] = [];
        const styles: string[] = [];
        for (const chunk of Object.values(ctx.bundle ?? {})) {
          if (chunk.type !== 'chunk') continue;
          if (!/PrototypePage\.tsx$|campus-map\.ts$/.test(chunk.facadeModuleId ?? '')) continue;
          modules.push(`/${chunk.fileName}`, ...chunk.imports.map((f) => `/${f}`));
          styles.push(...[...(chunk.viteMetadata?.importedCss ?? [])].map((f) => `/${f}`));
        }
        const args = [
          MAP_PATHS,
          [...new Set(modules)],
          [...new Set(styles)],
          [`/${MAPLIBRE_DIR}maplibre-gl-shared.mjs`, `/${MAPLIBRE_DIR}maplibre-gl.mjs`],
          `/${MAPLIBRE_DIR}maplibre-gl-worker.mjs`,
        ];
        const script = `(${preloadMapScreen.toString()})(${args.map((a) => JSON.stringify(a)).join(',')})`;
        return [{ tag: 'script', children: script, injectTo: 'head' }];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), vendorMapLibre()],
  define: { __MAPLIBRE_URL__: JSON.stringify(`/${MAPLIBRE_DIR}maplibre-gl.mjs`) },
  // Same caching as Cloudflare (public/_headers), so local load measurements are realistic.
  preview: { headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } },
  build: {
    target: 'es2022',
    sourcemap: 'hidden', // generated for error tracking, not linked from the served JS
  },
  test: {
    coverage: {
      provider: 'v8',
      // Spec §15.1: at least 90% coverage of core/.
      include: ['src/core/**/*.ts'],
      exclude: ['src/core/**/*.test.ts', 'src/core/**/*.d.ts'],
      reporter: ['text', 'json-summary', 'html'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
    projects: [
      {
        // core/ must run without a browser: plain Node, no DOM globals.
        test: {
          name: 'core',
          environment: 'node',
          include: ['src/core/**/*.test.ts', 'src/server/**/*.test.ts', 'tests/unit/**/*.test.ts'],
          exclude: ['**/*.perf.test.ts'],
        },
      },
      {
        // Speed budgets (spec §10/§12). Run on their own: parallel CPU-heavy tests would distort timings.
        test: {
          name: 'perf',
          environment: 'node',
          include: ['src/**/*.perf.test.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        // Database migrations and security policies, in PGlite (real Postgres in Node).
        test: {
          name: 'db',
          environment: 'node',
          include: ['tests/db/**/*.test.ts'],
          globalSetup: ['./tests/db/global-setup.ts'],
          // Building the migrated database image under full parallel load can take a while.
          testTimeout: 120_000,
          hookTimeout: 180_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: ['src/{ui,features,i18n,app}/**/*.test.{ts,tsx}', 'src/*.test.{ts,tsx}'],
          setupFiles: ['./src/test-setup.ts'],
        },
      },
    ],
  },
});
