/**
 * Builds the migrated test database image (Supabase shim + all migrations + the
 * local seed, which marks the database "local") and
 * caches it on disk, keyed by a hash of the shim and migration files, so it is
 * built once per change instead of once per test file.
 */
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = 'supabase/migrations';
const SHIM = join('tests', 'db', 'supabase-shim.sql');
const SEED = join('supabase', 'seed.sql');
const CACHE_DIR = join('node_modules', '.tmp', 'pglite');

function sources(): { name: string; sql: string }[] {
  return [
    { name: 'supabase-shim.sql', sql: readFileSync(SHIM, 'utf8') },
    ...readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => ({ name: f, sql: readFileSync(join(MIGRATIONS, f), 'utf8') })),
    { name: 'seed.sql', sql: readFileSync(SEED, 'utf8') },
  ];
}

export function templatePath(): string {
  const hash = createHash('sha256');
  for (const s of sources()) hash.update(s.name).update(s.sql);
  return join(CACHE_DIR, `template-${hash.digest('hex').slice(0, 16)}.tar.gz`);
}

/** Returns the cached image path, building it first if needed. */
export async function ensureTemplate(): Promise<string> {
  const path = templatePath();
  if (existsSync(path)) return path;
  const db = await PGlite.create({ extensions: { postgis } });
  for (const s of sources()) {
    try {
      await db.exec(s.sql);
    } catch (error) {
      throw new Error(`Migration ${s.name} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  const image = await db.dumpDataDir('gzip');
  await db.close();
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(path, new Uint8Array(await image.arrayBuffer()));
  return path;
}
