import { describe, expect, it } from 'vitest';
import {
  CACHE_CONTROL,
  campusPackFileName,
  campusTilesFileName,
  maxAgeSeconds,
} from './cache-policy';

describe('cache policy (spec §11 safe publishing, §12)', () => {
  it('manifest is always revalidated, so publishes and rollbacks reach phones fast', () => {
    const manifest = CACHE_CONTROL.manifest;
    const revalidates =
      manifest.includes('no-cache') || (maxAgeSeconds(manifest) ?? Infinity) <= 60;
    expect(revalidates).toBe(true);
    expect(manifest).not.toContain('immutable');
  });

  it('pack files are immutable and cached for a year', () => {
    expect(CACHE_CONTROL.pack).toContain('immutable');
    expect(maxAgeSeconds(CACHE_CONTROL.pack)).toBe(31_536_000);
  });

  it('versioned campus tiles are immutable too', () => {
    expect(CACHE_CONTROL.tiles).toContain('immutable');
  });

  it('pack and tile file names carry the version, so an immutable file never changes', () => {
    expect(campusPackFileName(7)).toBe('campus-pack-v7.json.gz');
    expect(campusTilesFileName(3)).toBe('campus-v3.pmtiles');
  });

  it('rejects versions that are not positive integers', () => {
    expect(() => campusPackFileName(0)).toThrow();
    expect(() => campusPackFileName(1.5)).toThrow();
    expect(() => campusTilesFileName(-1)).toThrow();
  });

  it('reads max-age from a Cache-Control value', () => {
    expect(maxAgeSeconds('public, max-age=60')).toBe(60);
    expect(maxAgeSeconds('no-cache')).toBeUndefined();
  });
});
