import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('pre-push hook (no push with failing checks, no direct pushes to main)', () => {
  const hook = readFileSync('.githooks/pre-push', 'utf8');

  it('is installed automatically by npm install', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.prepare).toBe('git config core.hooksPath .githooks');
  });

  it('is executable in git (so it runs on macOS/Linux clones too)', () => {
    expect(
      execFileSync('git', ['ls-files', '-s', '.githooks/pre-push'], { encoding: 'utf8' }),
    ).toMatch(/^100755 /);
  });

  it('stops on the first failure and runs the full check suite', () => {
    expect(hook).toMatch(/^set -e$/m);
    expect(hook).toContain('npm run ci');
  });

  it('refuses pushes to main', () => {
    expect(hook).toContain('refs/heads/main');
  });
});
