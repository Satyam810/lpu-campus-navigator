/**
 * Who can and can't do what (plan M4; spec §11 security).
 * Every forbidden action must be refused by the database itself.
 */
import type { Transaction } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb, type TestUser } from './harness';
import { assignZone, pt, seedFixture } from './seed';

let t: TestDb;
let admin: TestUser;
let editor: TestUser;
let verifier: TestUser;
let otherVerifier: TestUser;
let noRole: TestUser;

beforeAll(async () => {
  t = await createTestDb();
  await seedFixture(t.db);
  admin = await t.createUser('admin');
  editor = await t.createUser('editor');
  verifier = await t.createUser('verifier');
  otherVerifier = await t.createUser('verifier');
  noRole = await t.createUser(null);
  await assignZone(t.db, verifier.id);
  await assignZone(t.db, otherVerifier.id);
});

const rows = async (tx: Transaction, sql: string, params: unknown[] = []) =>
  (await tx.query<Record<string, unknown>>(sql, params)).rows;
const ids = async (tx: Transaction, table: string) =>
  (await rows(tx, `select id from public.${table} order by id`)).map((r) => r.id);

/** Asserts the statement is refused; returns the error message. */
async function refused(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected the database to refuse this, but it succeeded');
}

const ALL_TABLES = [
  'profiles',
  'campus_settings',
  'schedules',
  'schedule_exceptions',
  'buildings',
  'path_nodes',
  'entrances',
  'places',
  'path_edges',
  'landmarks',
  'qr_points',
  'closures',
  'room_formats',
  'search_dictionary',
  'zones',
  'zone_assignments',
  'verification_answers',
  'review_items',
  'reports',
  'audit_log',
  'pack_versions',
  'metrics_daily',
];

describe('blanket rules', () => {
  it('every table in public has Row-Level Security enabled', async () => {
    const result = await t.db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(result.rows).toEqual([]);
  });

  it('the public (anon) role holds no privileges on any table', async () => {
    const result = await t.db.query(
      `select table_name, privilege_type from information_schema.role_table_grants
       where grantee = 'anon' and table_schema = 'public'`,
    );
    expect(result.rows).toEqual([]);
  });

  it('the public (anon) role can run only health_check and campus_labels in public', async () => {
    // An explicit allowlist: both are read-only and return nothing private.
    const result = await t.db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
         and p.proname not like 'st\\_%' and p.proname not in ('health_check', 'campus_labels')`,
    );
    expect(result.rows).toEqual([]);
  });

  it('the private app schema is closed to anon and never exposed through the API', async () => {
    const result = await t.db.query<{ anon: boolean }>(
      `select has_schema_privilege('anon', 'app', 'usage') anon`,
    );
    expect(result.rows[0]).toEqual({ anon: false });
    const config = readFileSync('supabase/config.toml', 'utf8');
    const schemas = /^schemas = \[(.*)\]$/m.exec(config)?.[1] ?? '';
    expect(schemas).not.toContain('app');
  });
});

describe('signed out (anon)', () => {
  it.each(ALL_TABLES)('cannot read %s', async (table) => {
    const message = await refused(() =>
      t.asAnon((tx) => tx.query(`select * from public.${table} limit 1`)),
    );
    expect(message).toMatch(/permission denied/);
  });

  it('cannot write anything', async () => {
    await refused(() => t.asAnon((tx) => tx.query(`update public.buildings set name = 'x'`)));
    await refused(() =>
      t.asAnon((tx) =>
        tx.query(
          `insert into public.verification_answers (target_type, target_id, answer) values ('building', 'b-north', 'confirm')`,
        ),
      ),
    );
  });
});

describe('signed in without a role (just signed up)', () => {
  it('sees no campus data and only their own profile', async () => {
    await t.asUser(noRole, async (tx) => {
      expect(await ids(tx, 'buildings')).toEqual([]);
      expect(await ids(tx, 'zones')).toEqual([]);
      expect((await rows(tx, 'select user_id from public.profiles')).map((r) => r.user_id)).toEqual(
        [noRole.id],
      );
    });
  });

  it('cannot give themselves a role', async () => {
    await t.asUser(noRole, (tx) =>
      tx.query(`update public.profiles set role = 'admin' where user_id = $1`, [noRole.id]),
    );
    const role = await t.db.query('select role from public.profiles where user_id = $1', [
      noRole.id,
    ]);
    expect(role.rows[0]).toEqual({ role: null });
  });

  it('cannot answer verification questions', async () => {
    await refused(() =>
      t.asUser(noRole, (tx) =>
        tx.query(
          `insert into public.verification_answers (target_type, target_id, answer) values ('building', 'b-north', 'confirm')`,
        ),
      ),
    );
  });
});

describe('volunteer (verifier)', () => {
  it('sees only items inside their assigned zone', async () => {
    await t.asUser(verifier, async (tx) => {
      expect(await ids(tx, 'buildings')).toEqual(['b-north']);
      expect(await ids(tx, 'places')).toEqual(['p-north-cafe']);
      expect(await ids(tx, 'entrances')).toEqual(['en-north']);
      // Any path that enters the zone, so paths crossing a zone edge can still be verified.
      expect(await ids(tx, 'path_edges')).toEqual(['e-north-b', 'e-south-north']);
      expect(await ids(tx, 'zones')).toEqual(['z-north']);
    });
  });

  it('cannot edit campus data', async () => {
    await t.asUser(verifier, (tx) =>
      tx.query(`update public.buildings set name = 'Hacked' where id = 'b-north'`),
    );
    const name = await t.db.query(`select name from public.buildings where id = 'b-north'`);
    expect(name.rows[0]).toEqual({ name: 'Fixture North Hall' });
    await refused(() =>
      t.asUser(verifier, (tx) =>
        tx.query(
          `insert into public.buildings (name, footprint) values ('x', 'SRID=4326;POLYGON((0 0.006,0.001 0.006,0.001 0.007,0 0.006))')`,
        ),
      ),
    );
  });

  it('can answer about an item in their zone, once', async () => {
    await t.asUser(verifier, (tx) =>
      tx.query(
        `insert into public.verification_answers (target_type, target_id, answer) values ('place', 'p-north-cafe', 'confirm')`,
      ),
    );
    const message = await refused(() =>
      t.asUser(verifier, (tx) =>
        tx.query(
          `insert into public.verification_answers (target_type, target_id, answer) values ('place', 'p-north-cafe', 'confirm')`,
        ),
      ),
    );
    expect(message).toMatch(/duplicate|unique/i);
  });

  it('cannot answer about an item outside their zone', async () => {
    const message = await refused(() =>
      t.asUser(verifier, (tx) =>
        tx.query(
          `insert into public.verification_answers (target_type, target_id, answer) values ('building', 'b-south', 'confirm')`,
        ),
      ),
    );
    expect(message).toMatch(/row-level security/);
  });

  it('cannot answer in someone else’s name', async () => {
    await refused(() =>
      t.asUser(verifier, (tx) =>
        tx.query(
          `insert into public.verification_answers (target_type, target_id, answer, user_id) values ('building', 'b-north', 'confirm', $1)`,
          [otherVerifier.id],
        ),
      ),
    );
  });

  it('cannot change or delete answers (they are a permanent record)', async () => {
    await t.asUser(verifier, (tx) =>
      tx.query(`update public.verification_answers set answer = 'not_exists'`),
    );
    await t.asUser(verifier, (tx) => tx.query(`delete from public.verification_answers`));
    const answers = await t.db.query(
      `select answer from public.verification_answers where user_id = $1`,
      [verifier.id],
    );
    expect(answers.rows).toEqual([{ answer: 'confirm' }]);
  });

  it('sees only their own answers', async () => {
    await t.asUser(otherVerifier, async (tx) => {
      expect(await rows(tx, 'select * from public.verification_answers')).toEqual([]);
    });
  });

  it.each(['audit_log', 'pack_versions', 'review_items', 'metrics_daily', 'reports'])(
    'cannot read %s',
    async (table) => {
      await t.asUser(verifier, async (tx) => {
        expect(await rows(tx, `select * from public.${table}`)).toEqual([]);
      });
    },
  );

  it('cannot change their own role or zone', async () => {
    await t.asUser(verifier, (tx) =>
      tx.query(`update public.profiles set role = 'admin' where user_id = $1`, [verifier.id]),
    );
    await refused(() =>
      t.asUser(verifier, (tx) =>
        tx.query(`insert into public.zone_assignments values ('z-north', $1)`, [noRole.id]),
      ),
    );
    const role = await t.db.query('select role from public.profiles where user_id = $1', [
      verifier.id,
    ]);
    expect(role.rows[0]).toEqual({ role: 'verifier' });
  });
});

describe('editor', () => {
  it('sees and edits all campus data', async () => {
    await t.asUser(editor, async (tx) => {
      expect(await ids(tx, 'buildings')).toEqual(['b-north', 'b-south']);
      await tx.query(
        `update public.buildings set name = 'Fixture South Hall (renamed)' where id = 'b-south'`,
      );
    });
    const name = await t.db.query(`select name from public.buildings where id = 'b-south'`);
    expect(name.rows[0]).toEqual({ name: 'Fixture South Hall (renamed)' });
  });

  it('cannot change roles or read the audit log', async () => {
    await t.asUser(editor, (tx) =>
      tx.query(`update public.profiles set role = 'admin' where user_id = $1`, [editor.id]),
    );
    const role = await t.db.query('select role from public.profiles where user_id = $1', [
      editor.id,
    ]);
    expect(role.rows[0]).toEqual({ role: 'editor' });
    await t.asUser(editor, async (tx) =>
      expect(await rows(tx, 'select * from public.audit_log')).toEqual([]),
    );
  });

  it('cannot publish by writing pack_versions directly', async () => {
    await refused(() =>
      t.asUser(editor, (tx) =>
        tx.query(
          `insert into public.pack_versions (version, schema_version, file, sha256, size_bytes, status) values (99, 1, 'x', repeat('a', 64), 1, 'live')`,
        ),
      ),
    );
  });
});

describe('admin', () => {
  it('sees everything, including the audit log and review items', async () => {
    await t.asUser(admin, async (tx) => {
      expect(await ids(tx, 'buildings')).toEqual(['b-north', 'b-south']);
      expect((await rows(tx, 'select * from public.audit_log')).length).toBeGreaterThan(0);
      await rows(tx, 'select * from public.review_items');
    });
  });

  it('can assign roles, and the change is audited', async () => {
    await t.asUser(admin, (tx) =>
      tx.query(`update public.profiles set role = 'verifier' where user_id = $1`, [noRole.id]),
    );
    const audit = await t.db.query(
      `select action, actor from public.audit_log where entity = 'profiles' and entity_id = $1`,
      [noRole.id],
    );
    expect(audit.rows).toContainEqual({ action: 'role_change', actor: admin.id });
  });

  it('cannot publish by writing pack_versions directly either (only the publish function may)', async () => {
    await refused(() =>
      t.asUser(admin, (tx) =>
        tx.query(
          `insert into public.pack_versions (version, schema_version, file, sha256, size_bytes, status) values (99, 1, 'x', repeat('a', 64), 1, 'live')`,
        ),
      ),
    );
  });

  it('can clear answers to restart a disputed item', async () => {
    await t.asUser(admin, (tx) =>
      tx.query(`delete from public.verification_answers where target_id = 'p-north-cafe'`),
    );
    const left = await t.db.query(
      `select count(*)::int n from public.verification_answers where target_id = 'p-north-cafe'`,
    );
    expect(left.rows[0]).toEqual({ n: 0 });
  });
});

describe('edits are audited and lock their fields', () => {
  it('an editor’s change is logged with who and what', async () => {
    const audit = await t.db.query<{ actor: string; diff: Record<string, unknown> }>(
      `select actor, diff from public.audit_log where entity = 'buildings' and entity_id = 'b-south' and action = 'update'`,
    );
    expect(audit.rows[0]?.actor).toBe(editor.id);
    expect(JSON.stringify(audit.rows[0]?.diff)).toContain('renamed');
  });

  it('a manual change to gate rules is locked too', async () => {
    await t.asUser(editor, (tx) =>
      tx.query(
        `update public.entrances set name = 'Gate 3', vehicle_access = 'only' where id = 'en-north'`,
      ),
    );
    const locked = await t.db.query(
      `select locked_fields from public.entrances where id = 'en-north'`,
    );
    expect(locked.rows[0]).toEqual({ locked_fields: ['name', 'vehicle_access'] });
  });

  it('a manually edited field is locked so the OSM import can never overwrite it', async () => {
    const locked = await t.db.query(
      `select locked_fields from public.buildings where id = 'b-south'`,
    );
    expect(locked.rows[0]).toEqual({ locked_fields: ['name'] });
  });

  it('marking something verified by hand is only for admins', async () => {
    await t
      .asUser(editor, (tx) =>
        tx.query(
          `update public.buildings set verification_status = 'field_verified', verified_at = now() where id = 'b-north'`,
        ),
      )
      .catch(() => undefined);
    const status = await t.db.query(
      `select verification_status from public.buildings where id = 'b-north'`,
    );
    expect(status.rows[0]).toEqual({ verification_status: 'unverified' });
  });
});

describe('PostGIS sanity', () => {
  it('stores geometry in WGS84 (SRID 4326)', async () => {
    const r = await t.db.query(
      `select extensions.st_srid(point) srid from public.path_nodes limit 1`,
    );
    expect(r.rows[0]).toEqual({ srid: 4326 });
    expect(pt(1, 2)).toBe('SRID=4326;POINT(1 2)');
  });
});
