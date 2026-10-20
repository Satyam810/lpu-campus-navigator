/**
 * Production stays empty until backups work (Satyam, 2026-10-20): no publish
 * and no import into PRODUCTION until the backup environment exists and one
 * backup + restore test has succeeded. Staging and local databases are free.
 * Enforced inside the database, so no code path can skip it.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyImportPlan, readExistingRecords } from '../../src/server/import-osm/apply';
import { convertOsm, type OsmData } from '../../src/server/import-osm/convert';
import { planImport } from '../../src/server/import-osm/plan';
import { publishPack, type PackStorage } from '../../src/server/pack/publish';
import { createTestDb, type TestDb } from './harness';
import { seedFixture } from './seed';

class MemoryStorage implements PackStorage {
  files = new Map<string, Uint8Array>();
  async exists(path: string) {
    return this.files.has(path);
  }
  async upload(path: string, bytes: Uint8Array) {
    this.files.set(path, bytes);
  }
  async download(path: string) {
    return this.files.get(path);
  }
}

let t: TestDb;
let storage: MemoryStorage;
beforeEach(async () => {
  t = await createTestDb();
  await seedFixture(t.db);
  storage = new MemoryStorage();
});

const markAs = (environment: string, backupVerified = false) =>
  t.db.query(`update app.deployment set environment = $1, backup_verified_at = $2`, [
    environment,
    backupVerified ? '2026-10-20T02:00:00Z' : null,
  ]);
const publish = () =>
  publishPack(
    {
      db: t.db,
      storage,
      gzip: async (b) => new Uint8Array(gzipSync(b)),
      sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
      now: () => new Date('2026-10-20T10:00:00Z'),
    },
    { actor: null },
  );
const insertBuilding = () =>
  t.db.query(
    `insert into public.buildings (id, name, footprint) values ('b-x', 'X', 'SRID=4326;POLYGON((0 0,0.001 0,0.001 0.001,0 0.001,0 0))')`,
  );
const runImport = () => {
  const osm = JSON.parse(readFileSync('tests/fixtures/osm/fixture-osm.json', 'utf8')) as OsmData;
  const features = convertOsm(osm, {
    boundary: [
      [0, 0],
      [0.01, 0],
      [0.01, 0.009],
      [0, 0.009],
      [0, 0],
    ],
  });
  return t.db.transaction(async (tx) =>
    applyImportPlan(tx, planImport(features, await readExistingRecords(tx))),
  );
};

describe('production guard', () => {
  it('test and local databases are marked "local" and can publish', async () => {
    const { rows } = await t.db.query<{ environment: string }>(
      'select environment from app.deployment',
    );
    expect(rows).toEqual([{ environment: 'local' }]);
    expect((await publish()).ok).toBe(true);
  });

  it('staging publishes without a backup', async () => {
    await markAs('staging');
    expect((await publish()).ok).toBe(true);
  });

  it('production without a verified backup refuses to publish and uploads nothing', async () => {
    await markAs('production');
    const result = await publish();
    expect(result).toMatchObject({ ok: false, reason: 'locked' });
    expect(!result.ok && 'message' in result && result.message).toMatch(/backup/i);
    expect(storage.files.size).toBe(0);
    const { rows } = await t.db.query('select 1 from public.pack_versions');
    expect(rows).toHaveLength(0);
  });

  it('production without a verified backup refuses imports and direct writes', async () => {
    await markAs('production');
    await expect(runImport()).rejects.toThrow(/backup/i);
    await expect(insertBuilding()).rejects.toThrow(/backup/i);
    await expect(
      t.db.query(
        `insert into public.pack_versions (version, schema_version, file, sha256, size_bytes, published_at, status) values (1, 1, 'f', 's', 1, now(), 'live')`,
      ),
    ).rejects.toThrow(/backup/i);
    await expect(t.db.query(`delete from public.places`)).rejects.toThrow(/backup/i);
  });

  it('production opens once a backup + restore test has been recorded', async () => {
    await markAs('production', true);
    expect((await publish()).ok).toBe(true);
    await expect(insertBuilding()).resolves.toBeDefined();
  });

  it('an unmarked database is treated as production (fail closed)', async () => {
    await t.db.query('delete from app.deployment');
    await expect(insertBuilding()).rejects.toThrow(/not marked/i);
    expect(await publish()).toMatchObject({ ok: false, reason: 'locked' });
  });

  it('only one marker row; unknown environments are rejected', async () => {
    await expect(
      t.db.query(`insert into app.deployment (environment) values ('staging')`),
    ).rejects.toThrow();
    await expect(markAs('prod')).rejects.toThrow();
  });

  it('API users cannot read or change the marker', async () => {
    const admin = await t.createUser('admin');
    await expect(
      t.asUser(admin, (tx) => tx.query('update app.deployment set backup_verified_at = now()')),
    ).rejects.toThrow(/permission denied/i);
    await expect(t.asAnon((tx) => tx.query('select * from app.deployment'))).rejects.toThrow(
      /permission denied/i,
    );
  });
});
