/**
 * Test database: real Postgres 17 + PostGIS running in Node (PGlite), with our
 * Supabase migrations applied in order. Each test file gets a fresh database.
 * CI also runs the migrations against a real Supabase stack.
 */
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = 'supabase/migrations';

export type Role = 'admin' | 'editor' | 'reviewer' | 'publisher' | 'verifier' | null;
export interface TestUser {
  id: string;
  email: string;
}

export interface TestDb {
  db: PGlite;
  /** Runs `fn` as the anonymous (signed-out) API role. Rolls back afterwards. */
  asAnon<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Runs `fn` as a signed-in user. Commits, so later steps see the effects. */
  asUser<T>(user: TestUser, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Creates an auth user with the given app role (null = signed up, no role). */
  createUser(role: Role, email?: string): Promise<TestUser>;
}

/** Migrated database image, built once per test file and copied for each test. */
let template: Promise<Blob> | undefined;

async function migratedTemplate(): Promise<Blob> {
  const db = await PGlite.create({ extensions: { postgis } });
  await db.exec(readFileSync(join('tests', 'db', 'supabase-shim.sql'), 'utf8'));
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  const image = await db.dumpDataDir('none');
  await db.close();
  return image;
}

export async function createTestDb(): Promise<TestDb> {
  template ??= migratedTemplate();
  const db = await PGlite.create({ extensions: { postgis }, loadDataDir: await template });

  async function as<T>(
    role: string,
    claims: object,
    fn: (tx: Transaction) => Promise<T>,
    commit: boolean,
  ) {
    return db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await tx.exec(`set local role ${role}`);
      const result = await fn(tx);
      await tx.exec('reset role');
      if (!commit) await tx.rollback();
      return result;
    });
  }

  return {
    db,
    asAnon: (fn) => as('anon', { role: 'anon' }, fn, false),
    asUser: (user, fn) =>
      as('authenticated', { sub: user.id, role: 'authenticated', email: user.email }, fn, true),
    async createUser(role, email) {
      const user = { id: randomUUID(), email: email ?? `${randomUUID()}@example.test` };
      await db.query('insert into auth.users (id, email) values ($1, $2)', [user.id, user.email]);
      // The sign-up trigger already created the profile (no role); set the role as the owner would.
      await db.query('update public.profiles set role = $2 where user_id = $1', [user.id, role]);
      return user;
    },
  };
}
