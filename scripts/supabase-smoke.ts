/**
 * End-to-end check against a REAL Supabase stack (CI: `supabase start`).
 * Uses only local development keys read from `supabase status -o env` at run
 * time; nothing secret is stored. Exits 1 on the first failure.
 *
 * Covers: migrations + RLS on the real platform, anon access, the publish-pack
 * and record-stats Edge Functions, role checks, safe publish (invalid data
 * changes nothing), rollback, the M2 loader reading the published pack, and
 * the health check.
 */
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import postgres from 'postgres';
import { loadCampusPack } from '../src/core/pack/load';
import { checkHealth } from '../src/server/health';
import { seedFixture } from '../tests/db/seed';

const env = (name: string, ...fallbacks: string[]) => {
  for (const n of [name, ...fallbacks]) if (process.env[n]) return process.env[n] as string;
  throw new Error(`Missing ${name} (run: supabase status -o env)`);
};
const API = env('API_URL');
const PUBLIC_KEY = env('ANON_KEY', 'PUBLISHABLE_KEY');
const SERVER_KEY = env('SERVICE_ROLE_KEY', 'SECRET_KEY');
const sql = postgres(env('DB_URL'), { max: 1, onnotice: () => {} });
const db = { query: (text: string, params: unknown[] = []) => sql.unsafe(text, params as never[]) };

let step = 0;
async function check(name: string, run: () => Promise<void>) {
  step++;
  try {
    await run();
    console.log(`✓ ${step}. ${name}`);
  } catch (error) {
    console.error(`✗ ${step}. ${name}\n   ${(error as Error).message}`);
    await sql.end();
    process.exit(1);
  }
}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function createUser(role: string): Promise<string> {
  const email = `${role}-${randomUUID()}@example.test`;
  // Meets the auth password rule (lower + upper case + digits, 12+ characters).
  const password = `Lpu-${randomUUID()}-X9`;
  const created = await fetch(`${API}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SERVER_KEY,
      authorization: `Bearer ${SERVER_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const createdBody = await created.text(); // read once: a body can only be read one time
  expect(created.ok, `creating ${role} user failed: ${created.status} ${createdBody}`);
  const { id } = JSON.parse(createdBody) as { id: string };
  await db.query('update public.profiles set role = $2 where user_id = $1', [id, role]);
  const signIn = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(signIn.ok, `sign-in failed: ${signIn.status}`);
  return ((await signIn.json()) as { access_token: string }).access_token;
}

async function callPublish(token: string, body: object) {
  const res = await fetch(`${API}/functions/v1/publish-pack`, {
    method: 'POST',
    headers: {
      apikey: PUBLIC_KEY,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    body: (await res.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

async function liveManifest() {
  const res = await fetch(
    `${API}/storage/v1/object/public/packs/pack-manifest.json?t=${Date.now()}`,
  );
  return res.ok ? ((await res.json()) as { version: number; sha256: string }) : undefined;
}

let adminToken = '';
let verifierToken = '';

await check('migrations applied: every public table has Row-Level Security', async () => {
  const rows = await db.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
  );
  expect(rows.length === 0, `tables without RLS: ${JSON.stringify(rows)}`);
});

await check('signed out: tables are refused, health_check works', async () => {
  const table = await fetch(`${API}/rest/v1/buildings?select=id`, {
    headers: { apikey: PUBLIC_KEY },
  });
  expect(
    table.status === 401 || table.status === 403,
    `anon read buildings returned ${table.status}`,
  );
  const health = await fetch(`${API}/rest/v1/rpc/health_check`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(health.ok, `health_check returned ${health.status}`);
  expect(((await health.json()) as { ok: boolean }).ok === true, 'health_check did not say ok');
});

await check('seed synthetic campus and create an admin and a volunteer', async () => {
  // supabase/seed.sql marks local stacks; repeated here so the smoke test never depends on it.
  await db.query(
    `insert into app.deployment (environment) values ('local') on conflict (one_row) do nothing`,
  );
  await seedFixture(db);
  adminToken = await createUser('admin');
  verifierToken = await createUser('verifier');
});

await check('a volunteer cannot publish (403)', async () => {
  const { status } = await callPublish(verifierToken, { action: 'publish' });
  expect(status === 403, `expected 403, got ${status}`);
});

await check('no sign-in cannot publish (401)', async () => {
  const res = await fetch(`${API}/functions/v1/publish-pack`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY },
  });
  expect(res.status === 401, `expected 401, got ${res.status}`);
});

await check('the admin publishes version 1', async () => {
  const { status, body } = await callPublish(adminToken, { action: 'publish' });
  expect(
    status === 200 && body.version === 1,
    `publish returned ${status} ${JSON.stringify(body)}`,
  );
  expect((await liveManifest())?.version === 1, 'manifest is not v1');
});

await check('the M2 loader downloads and verifies the published pack', async () => {
  const result = await loadCampusPack({
    baseUrl: `${API}/storage/v1/object/public/packs/`,
    fetch: (url) => fetch(url),
    store: { read: async () => undefined, write: async () => {} },
    sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
    gunzip: async (b) => new Uint8Array(gunzipSync(b)),
    now: () => new Date(),
  });
  expect(
    result.status === 'ready' && result.source === 'network',
    `loader said ${JSON.stringify(result).slice(0, 200)}`,
  );
});

await check('invalid data is refused (422) and changes nothing', async () => {
  await db.query(`delete from public.entrances where building_id = 'b-south'`);
  const { status, body } = await callPublish(adminToken, { action: 'publish' });
  expect(
    status === 422 && body.reason === 'invalid',
    `expected 422 invalid, got ${status} ${JSON.stringify(body).slice(0, 200)}`,
  );
  expect((await liveManifest())?.version === 1, 'manifest changed after a refused publish');
  await db.query(
    `insert into public.entrances (id, building_id, node_id, point, kind) values ('en-south', 'b-south', 'n-b-south', 'SRID=4326;POINT(0.006 0.002)', 'main')`,
  );
});

await check('publish version 2, then roll back to version 1', async () => {
  await db.query(
    `update public.buildings set name = 'Fixture North Hall (v2)' where id = 'b-north'`,
  );
  const v2 = await callPublish(adminToken, { action: 'publish' });
  expect(v2.status === 200 && v2.body.version === 2, `v2 publish returned ${v2.status}`);
  const v1Sha = (await db.query(`select sha256 from public.pack_versions where version = 1`))[0]
    ?.sha256;
  const back = await callPublish(adminToken, { action: 'rollback', toVersion: 1 });
  expect(back.status === 200, `rollback returned ${back.status} ${JSON.stringify(back.body)}`);
  const manifest = await liveManifest();
  expect(
    manifest?.version === 1 && manifest.sha256 === v1Sha,
    'manifest does not point back to v1',
  );
});

await check('record-stats counts an anonymous search and refuses unknown metrics', async () => {
  const ok = await fetch(`${API}/functions/v1/record-stats`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ metric: 'search' }),
  });
  expect(ok.status === 204, `record-stats returned ${ok.status}`);
  const bad = await fetch(`${API}/functions/v1/record-stats`, {
    method: 'POST',
    headers: { apikey: PUBLIC_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ metric: 'user_location' }),
  });
  expect(bad.status === 400, `unknown metric returned ${bad.status}`);
  const rows = await db.query(`select value from public.metrics_daily where metric = 'search'`);
  expect(Number(rows[0]?.value) === 1, 'search counter is not 1');
});

await check('the health check passes against this project', async () => {
  const result = await checkHealth(
    { name: 'local', supabaseUrl: API, publishableKey: PUBLIC_KEY },
    {
      fetch: (url, init) => fetch(url, init),
      sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
      gunzip: async (b) => new Uint8Array(gunzipSync(b)),
    },
  );
  expect(result.ok, JSON.stringify(result.checks));
});

await sql.end();
console.log(`All ${step} checks passed against a real Supabase stack.`);
