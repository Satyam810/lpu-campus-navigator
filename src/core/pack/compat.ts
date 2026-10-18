/**
 * Pack schema versions this build of the app understands (spec §12).
 * A newer pack is never forced on an older app: it keeps its last compatible
 * pack and asks the user to refresh.
 */
export const SUPPORTED_SCHEMA_VERSIONS = { min: 1, max: 1 } as const;

export type SchemaCompatibility = 'ok' | 'too_new' | 'too_old';

export function checkSchemaVersion(schemaVersion: number): SchemaCompatibility {
  if (schemaVersion > SUPPORTED_SCHEMA_VERSIONS.max) return 'too_new';
  if (schemaVersion < SUPPORTED_SCHEMA_VERSIONS.min) return 'too_old';
  return 'ok';
}
