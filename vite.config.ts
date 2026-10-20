import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // MapLibre's worker is an ES module.
  worker: { format: 'es' },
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
