import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'coverage',
      'playwright-report',
      'test-results',
      'tests/fixtures/boundaries/**',
      'supabase/functions/_shared/server.bundle.js',
      'docs/design/directions/**', // static design mocks, not app code
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ['*.{js,cjs,ts}', 'tests/**/*.ts', 'scripts/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    // Editor-time guard for the UI-free core. CI enforces the same rule with dependency-cruiser.
    files: ['src/core/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'react',
                'react-*',
                'react/*',
                'maplibre-gl',
                'pmtiles',
                'i18next',
                '@fontsource*',
              ],
              message: 'src/core must stay UI-free (spec §5).',
            },
            {
              group: ['**/ui/**', '**/features/**', '**/i18n/**', '**/app/**'],
              message: 'src/core must not import UI code (spec §5).',
            },
          ],
        },
      ],
    },
  },
  {
    // In tests, a wrong `!` assumption fails the test loudly, which is what we want.
    files: ['**/*.test.{ts,tsx}', 'tests/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
