/**
 * Architecture rules, enforced in CI (npm run check:boundaries).
 * Spec §5: core/ never imports UI or map code, so it runs in Node and can be
 * reused by the server and a future native app.
 */
const CORE = '(^|/)src/core/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'core-no-ui-code',
      severity: 'error',
      comment: 'src/core must not import from ui/, features/, i18n/ or app code.',
      from: { path: CORE },
      to: { path: '(^|/)src/(?!core/)' },
    },
    {
      name: 'core-no-ui-libraries',
      severity: 'error',
      comment: 'src/core must not depend on React, MapLibre, PMTiles, i18n or fonts.',
      from: { path: CORE },
      to: {
        path: 'node_modules/(react|react-dom|react-i18next|i18next|maplibre-gl|pmtiles|@fontsource[^/]*|@testing-library/[^/]+)/',
      },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)tests/fixtures/boundaries/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.app.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};
