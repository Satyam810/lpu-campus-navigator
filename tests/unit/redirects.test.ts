import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_ROUTE_PATTERNS } from '../../src/app/routes';

/** Parses a Cloudflare Pages `_redirects` file into [from, to, status] rules. */
const rules = readFileSync('public/_redirects', 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line !== '' && !line.startsWith('#'))
  .map((line) => line.split(/\s+/) as [string, string, string?]);

/** Cloudflare-style match: "*" matches the rest of the path. */
const matches = (pattern: string, path: string) =>
  pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : pattern === path;

describe('Cloudflare routing (public/_redirects + public/404.html)', () => {
  it('ships a 404.html, which turns off "serve the app for every path"', () => {
    expect(existsSync('public/404.html')).toBe(true);
  });

  it.each(APP_ROUTE_PATTERNS)('serves the app for %s (rewrite, not redirect)', (pattern) => {
    expect(rules).toContainEqual([pattern, '/index.html', '200']);
  });

  it.each([
    '/packs/pack-manifest.json',
    '/packs/campus-pack-v9.json.gz',
    '/tiles/campus-v2.pmtiles',
    '/assets/index-OLD.js',
  ])('no rule touches the data path %s, so a missing file is a real 404', (path) => {
    expect(rules.filter(([from]) => matches(from, path))).toEqual([]);
  });

  it('has no catch-all rule', () => {
    expect(rules.map(([from]) => from)).not.toContain('/*');
  });
});
