import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CACHE_CONTROL } from '../../src/core/pack/cache-policy';

/** Parses a Cloudflare Pages `_headers` file into { pathPattern: { header: value } }. */
function parseHeaders(text: string): Record<string, Record<string, string>> {
  const rules: Record<string, Record<string, string>> = {};
  let current: Record<string, string> | undefined;
  for (const raw of text.split('\n')) {
    if (raw.trim() === '' || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = rules[raw.trim()] = {};
    } else if (current) {
      const i = raw.indexOf(':');
      current[raw.slice(0, i).trim().toLowerCase()] = raw.slice(i + 1).trim();
    }
  }
  return rules;
}

const rules = parseHeaders(readFileSync('public/_headers', 'utf8'));

describe('deploy cache headers (public/_headers)', () => {
  it('serves the pack manifest with the revalidating policy', () => {
    expect(rules['/packs/pack-manifest.json']?.['cache-control']).toBe(CACHE_CONTROL.manifest);
  });

  it('serves pack files as immutable', () => {
    expect(rules['/packs/campus-pack-*']?.['cache-control']).toBe(CACHE_CONTROL.pack);
  });

  it('serves versioned campus tiles as immutable', () => {
    expect(rules['/tiles/campus-*']?.['cache-control']).toBe(CACHE_CONTROL.tiles);
  });

  it('never caches the service worker, so app updates are picked up', () => {
    expect(rules['/sw.js']?.['cache-control']).toBe('no-cache');
  });

  it('does not set Cache-Control on the catch-all rule (Cloudflare would merge it into every file)', () => {
    expect(rules['/*']?.['cache-control']).toBeUndefined();
  });

  it('sends no referrer, so visited URLs never leak to other sites', () => {
    expect(rules['/*']?.['referrer-policy']).toBe('no-referrer');
  });
});
