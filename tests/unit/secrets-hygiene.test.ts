import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
const isIgnored = (path: string) => {
  try {
    git('check-ignore', '-q', '--no-index', path);
    return true;
  } catch {
    return false;
  }
};

describe('secrets never reach git (plan non-negotiable 2)', () => {
  it.each([
    '.env',
    '.env.local',
    '.env.production',
    '.env.staging',
    'supabase/.env',
    'backups/db.sql.age',
  ])('%s is git-ignored', (path) => {
    expect(isIgnored(path)).toBe(true);
  });

  it('.env.example is NOT ignored (it documents names, never values)', () => {
    expect(isIgnored('.env.example')).toBe(false);
  });

  it('no .env file is tracked', () => {
    const tracked = git('ls-files').split('\n');
    expect(
      tracked.filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')),
    ).toEqual([]);
  });

  it('.env.example lists variable names with empty values only', () => {
    const lines = readFileSync('.env.example', 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/^[A-Z][A-Z0-9_]*=$/);
  });

  it('the secret scanner config exists and covers Supabase secret keys', () => {
    expect(readFileSync('.gitleaks.toml', 'utf8')).toContain('sb_secret_');
  });
});
