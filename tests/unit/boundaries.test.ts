import { cruise } from 'dependency-cruiser';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const config = require('../../.dependency-cruiser.cjs');

async function violationsFor(path: string) {
  const result = await cruise([path], {
    validate: true,
    ruleSet: { forbidden: config.forbidden },
    doNotFollow: { path: 'node_modules' },
    // Same package resolution as the CLI (e.g. packages that only export "import").
    enhancedResolveOptions: config.options.enhancedResolveOptions,
  });
  if (typeof result.output === 'string') throw new Error('expected JSON output');
  return result.output.summary.violations.map((v) => ({ rule: v.rule.name, from: v.from }));
}

describe('core is UI-free (spec §5)', () => {
  it('flags a core file that imports UI code', async () => {
    const v = await violationsFor('tests/fixtures/boundaries/src/core/imports-ui.ts');
    expect(v).toContainEqual(
      expect.objectContaining({
        rule: 'core-no-ui-code',
        from: expect.stringContaining('imports-ui'),
      }),
    );
  });

  it('flags a core file that imports React', async () => {
    const v = await violationsFor('tests/fixtures/boundaries/src/core/imports-react.ts');
    expect(v).toContainEqual(expect.objectContaining({ rule: 'core-no-ui-libraries' }));
  });

  it('accepts a clean core file', async () => {
    expect(await violationsFor('tests/fixtures/boundaries/src/core/clean.ts')).toEqual([]);
  });

  // Analyses every file in src/; slow under load, so it gets a generous time limit.
  it('the real src/ has no violations', { timeout: 60_000 }, async () => {
    expect(await violationsFor('src')).toEqual([]);
  });
});
