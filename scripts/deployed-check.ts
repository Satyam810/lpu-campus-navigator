/**
 * Checks a deployed Supabase project (staging or production) right after a
 * deploy. Read-only: writes nothing (calls are made so they are refused).
 *   DATABASE_URL  pooler URL (session mode, no password in it)
 *   PGPASSWORD    the database password (GitHub secret; never printed)
 *   PROJECT_URL   https://<ref>.supabase.co
 *   TARGET        staging | production (optional: the expected database mark)
 */
import { readdirSync } from 'node:fs';
import postgres from 'postgres';

const projectUrl = process.env.PROJECT_URL ?? '';
const rawUrl = new URL(process.env.DATABASE_URL ?? '');
rawUrl.password = ''; // the password comes only from PGPASSWORD
if (rawUrl.port === '6543') rawUrl.port = '5432'; // session mode, not transaction mode
const sql = postgres(rawUrl.toString(), {
  max: 1,
  password: process.env.PGPASSWORD,
  ssl: 'require',
  onnotice: () => {},
});

let step = 0;
let failed = false;
async function check(name: string, run: () => Promise<string | undefined>) {
  step++;
  try {
    const detail = await run();
    console.log(`✓ ${step}. ${name}${detail ? ` (${detail})` : ''}`);
  } catch (error) {
    failed = true;
    console.error(`✗ ${step}. ${name}\n   ${(error as Error).message}`);
  }
}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

await check('every migration in the repo is applied', async () => {
  const local = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .map((f) => f.split('_')[0] as string)
    .sort();
  const rows = await sql<
    { version: string }[]
  >`select version from supabase_migrations.schema_migrations order by version`;
  const applied = new Set(rows.map((r) => r.version));
  const missing = local.filter((v) => !applied.has(v));
  expect(missing.length === 0, `not applied: ${missing.join(', ')}`);
  return `${local.length} migrations`;
});

await check('every public table has Row-Level Security', async () => {
  const rows = await sql`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`;
  expect(rows.length === 0, `without RLS: ${rows.map((r) => r.relname).join(', ')}`);
});

await check('signed-out role has no table privileges', async () => {
  const rows = await sql`
    select table_name, privilege_type from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public'`;
  expect(rows.length === 0, JSON.stringify(rows));
});

await check('signed-in role has table access (filtered by RLS)', async () => {
  const rows = await sql`
    select count(*)::int n from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public' and privilege_type = 'SELECT'`;
  expect((rows[0]?.n ?? 0) >= 20, `only ${rows[0]?.n} tables readable`);
});

await check('health_check works for the signed-out role', async () => {
  const rows = await sql.begin(async (tx) => {
    await tx`set local role anon`;
    return tx<{ r: { ok: boolean; liveVersion: number | null } }[]>`select public.health_check() r`;
  });
  expect(rows[0]?.r.ok === true, 'health_check did not return ok');
  return `live pack version: ${rows[0]?.r.liveVersion ?? 'none yet'}`;
});

await check('database is marked and the production guard is on', async () => {
  const [mark] = await sql<
    { environment: string; verified: string | null }[]
  >`select environment, to_char(backup_verified_at, 'YYYY-MM-DD') verified from app.deployment`;
  expect(mark, 'no mark in app.deployment (campus writes are refused until it is marked)');
  const target = process.env.TARGET;
  expect(!target || mark.environment === target, `marked ${mark.environment}, expected ${target}`);
  const [guards] = await sql<
    { n: number }[]
  >`select count(*)::int n from pg_trigger where tgname = 'production_guard'`;
  expect(guards?.n === 16, `${guards?.n ?? 0} of 16 guard triggers present`);
  const locked = mark.environment === 'production' && !mark.verified;
  return `${mark.environment}; ${locked ? 'LOCKED until a backup + restore test succeeds' : mark.verified ? `backup verified ${mark.verified}` : 'no backup needed'}`;
});

await check('packs storage bucket exists and is public', async () => {
  const rows = await sql`select public from storage.buckets where id = 'packs'`;
  expect(rows[0]?.public === true, 'packs bucket missing or not public');
});

await check('new sign-ups get a profile (trigger on auth.users)', async () => {
  const rows = await sql`
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth' and c.relname = 'users' and t.tgname = 'on_auth_user_created'`;
  expect(rows.length === 1, 'trigger missing');
});

await check('publish-pack is deployed and refuses callers without sign-in (401)', async () => {
  const res = await fetch(`${projectUrl}/functions/v1/publish-pack`, { method: 'POST' });
  expect(res.status === 401, `got ${res.status}`);
});

await check('record-stats is deployed and refuses unknown metrics (400)', async () => {
  const res = await fetch(`${projectUrl}/functions/v1/record-stats`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ metric: 'deploy_check_not_a_metric' }),
  });
  expect(res.status === 400, `got ${res.status}`);
});

await sql.end();
console.log(
  failed ? 'Deployed project check FAILED.' : `All ${step} checks passed on ${projectUrl}.`,
);
if (failed) process.exit(1);
