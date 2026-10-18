/**
 * HTTP caching rules for published files. Used by the Cloudflare `_headers`
 * file (checked by tests/unit/headers.test.ts) and, from M4, by `publish-pack`
 * when uploading to Supabase Storage.
 *
 * Why: clients find the current pack through the manifest. If the manifest
 * were cached, a new publish or a rollback could take hours to reach phones.
 * Pack and tile files are never changed after upload (the version is in the
 * name), so they can be cached forever.
 */
export const CACHE_CONTROL = {
  manifest: 'no-cache',
  pack: 'public, max-age=31536000, immutable',
  tiles: 'public, max-age=31536000, immutable',
} as const;

function assertVersion(version: number): void {
  if (!Number.isInteger(version) || version < 1) {
    throw new RangeError(`Version must be a positive integer, got ${version}`);
  }
}

export function campusPackFileName(version: number): string {
  assertVersion(version);
  return `campus-pack-v${version}.json.gz`;
}

export function campusTilesFileName(version: number): string {
  assertVersion(version);
  return `campus-v${version}.pmtiles`;
}

/** Returns the max-age in seconds from a Cache-Control value, or undefined if absent. */
export function maxAgeSeconds(cacheControl: string): number | undefined {
  const match = /(?:^|,)\s*max-age=(\d+)/.exec(cacheControl);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}
