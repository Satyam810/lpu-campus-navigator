/**
 * Safe publishing (spec §11; plan M4 "a publish with validation errors changes
 * nothing"; non-negotiable 4): build -> validate -> immutable pack file ->
 * versions + audit + manifest switch in one transaction. Rollback re-points the manifest.
 */
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { CACHE_CONTROL } from '../../src/core/pack/cache-policy';
import { loadCampusPack, type HttpResponse } from '../../src/core/pack/load';
import { packManifestSchema } from '../../src/core/pack/schema';
import { buildPackFromDatabase } from '../../src/server/pack/build';
import {
  publishPack,
  rollbackPack,
  type PackStorage,
  type PublishDeps,
} from '../../src/server/pack/publish';
import { createTestDb, type TestDb, type TestUser } from './harness';
import { seedFixture } from './seed';

class MemoryStorage implements PackStorage {
  files = new Map<string, { bytes: Uint8Array; contentType: string; cacheControl: string }>();
  failNextUploadOf?: string;
  async exists(path: string) {
    return this.files.has(path);
  }
  async upload(
    path: string,
    bytes: Uint8Array,
    options: { contentType: string; cacheControl: string; upsert: boolean },
  ) {
    if (this.failNextUploadOf === path) {
      this.failNextUploadOf = undefined;
      throw new Error('storage unavailable');
    }
    if (!options.upsert && this.files.has(path)) throw new Error(`${path} already exists`);
    this.files.set(path, {
      bytes,
      contentType: options.contentType,
      cacheControl: options.cacheControl,
    });
  }
  async download(path: string) {
    return this.files.get(path)?.bytes;
  }
  manifest() {
    const file = this.files.get('pack-manifest.json');
    return file
      ? packManifestSchema.parse(JSON.parse(new TextDecoder().decode(file.bytes)))
      : undefined;
  }
}

let t: TestDb;
let storage: MemoryStorage;
let publisher: TestUser;

beforeEach(async () => {
  t = await createTestDb();
  await seedFixture(t.db);
  storage = new MemoryStorage();
  publisher = await t.createUser('admin');
});

const deps = (): PublishDeps => ({
  db: t.db,
  storage,
  gzip: async (b) => new Uint8Array(gzipSync(b)),
  sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
  now: () => new Date('2026-10-19T10:00:00Z'),
});
const versions = async () =>
  (
    await t.db.query<{ version: number; status: string }>(
      `select version, status from public.pack_versions order by version`,
    )
  ).rows;

describe('buildPackFromDatabase', () => {
  it('builds a pack that passes the schema and validation', async () => {
    const { pack, report } = await buildPackFromDatabase(t.db, {
      version: 1,
      generatedAt: '2026-10-19T10:00:00Z',
    });
    expect(report.errors).toEqual([]);
    if (!pack) throw new Error('expected a pack');
    expect(pack.mainGates).toEqual(['en-gate']);
    expect(pack.campus.bounds).toEqual([0, 0, 0.01, 0.01]);
    expect(pack.buildings.map((b) => b.id).sort()).toEqual(['b-north', 'b-south']);
    expect(pack.license).toBe('ODbL-1.0');
  });

  it('carries gate names and vehicle rules into the pack', async () => {
    await t.db.query(
      `update public.entrances set name = 'Fixture Gate 1', vehicle_access = 'allowed' where id = 'en-gate'`,
    );
    const { pack } = await buildPackFromDatabase(t.db, {
      version: 1,
      generatedAt: '2026-10-19T10:00:00Z',
    });
    expect(pack?.entrances.find((e) => e.id === 'en-gate')).toMatchObject({
      name: 'Fixture Gate 1',
      vehicleAccess: 'allowed',
    });
  });

  it('refuses to publish a vehicles-only main gate', async () => {
    await t.db.query(`update public.entrances set vehicle_access = 'only' where id = 'en-gate'`);
    const { report } = await buildPackFromDatabase(t.db, {
      version: 1,
      generatedAt: '2026-10-19T10:00:00Z',
    });
    expect(report.errors.map((e) => e.code)).toContain('main_gate_not_for_visitors');
  });

  it('never includes who verified something', async () => {
    const { pack } = await buildPackFromDatabase(t.db, {
      version: 1,
      generatedAt: '2026-10-19T10:00:00Z',
    });
    expect(JSON.stringify(pack)).not.toMatch(/verified_?by/i);
  });
});

describe('publishPack', () => {
  it('publishes version 1: immutable pack file, then a no-cache manifest pointing to it', async () => {
    const result = await publishPack(deps(), { actor: publisher.id });
    expect(result).toMatchObject({ ok: true, version: 1 });
    const file = storage.files.get('campus-pack-v1.json.gz')!;
    expect(file.cacheControl).toBe(CACHE_CONTROL.pack);
    expect(storage.files.get('pack-manifest.json')!.cacheControl).toBe(CACHE_CONTROL.manifest);
    const manifest = storage.manifest()!;
    expect(manifest.version).toBe(1);
    expect(createHash('sha256').update(gunzipSync(file.bytes)).digest('hex')).toBe(manifest.sha256);
    expect(await versions()).toEqual([{ version: 1, status: 'live' }]);
  });

  it('records who published, with a change summary, in the audit log', async () => {
    await publishPack(deps(), { actor: publisher.id });
    const audit = await t.db.query<{ actor: string; diff: { version: number } }>(
      `select actor, diff from public.audit_log where action = 'publish'`,
    );
    expect(audit.rows).toEqual([
      { actor: publisher.id, diff: expect.objectContaining({ version: 1 }) },
    ]);
    const summary = await t.db.query<{ change_summary: { added: Record<string, number> } }>(
      `select change_summary from public.pack_versions where version = 1`,
    );
    expect(summary.rows[0]?.change_summary.added.buildings).toBe(2);
  });

  it('refuses data with validation errors and changes NOTHING', async () => {
    await publishPack(deps(), { actor: publisher.id });
    const before = new Map(storage.files);
    await t.db.query(`delete from public.entrances where building_id = 'b-south'`); // building without entrance
    const result = await publishPack(deps(), { actor: publisher.id });
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    const codes = !result.ok && result.reason === 'invalid' ? result.errors.map((e) => e.code) : [];
    expect(codes).toContain('building_without_entrance');
    expect(storage.files).toEqual(before);
    expect(await versions()).toEqual([{ version: 1, status: 'live' }]);
  });

  it('a second publish becomes live; the first becomes previous', async () => {
    await publishPack(deps(), { actor: publisher.id });
    await t.db.query(
      `update public.buildings set name = 'Fixture North Hall (v2)' where id = 'b-north'`,
    );
    const result = await publishPack(deps(), { actor: publisher.id });
    expect(result).toMatchObject({ ok: true, version: 2 });
    expect(await versions()).toEqual([
      { version: 1, status: 'previous' },
      { version: 2, status: 'live' },
    ]);
    expect(storage.manifest()!.version).toBe(2);
    expect(storage.files.has('campus-pack-v1.json.gz')).toBe(true); // old packs are kept
  });

  it('if switching the manifest fails, the database is unchanged and the old manifest stays', async () => {
    await publishPack(deps(), { actor: publisher.id });
    await t.db.query(`update public.buildings set name = 'Changed' where id = 'b-north'`);
    storage.failNextUploadOf = 'pack-manifest.json';
    const result = await publishPack(deps(), { actor: publisher.id });
    expect(result).toMatchObject({ ok: false, reason: 'storage_failed' });
    expect(await versions()).toEqual([{ version: 1, status: 'live' }]);
    expect(storage.manifest()!.version).toBe(1);
  });

  it('clients following the manifest always get a complete, valid pack (end to end with the M2 loader)', async () => {
    await publishPack(deps(), { actor: publisher.id });
    const result = await loadCampusPack({
      baseUrl: '/packs/',
      fetch: async (url): Promise<HttpResponse> => {
        const bytes = storage.files.get(url.replace('/packs/', ''))?.bytes;
        return {
          ok: bytes !== undefined,
          status: bytes ? 200 : 404,
          headers: { get: () => null },
          arrayBuffer: async () => (bytes ?? new Uint8Array()).slice().buffer as ArrayBuffer,
        };
      },
      store: { read: async () => undefined, write: async () => {} },
      sha256Hex: async (b) => createHash('sha256').update(b).digest('hex'),
      gunzip: async (b) => new Uint8Array(gunzipSync(b)),
      now: () => new Date(),
    });
    expect(result).toMatchObject({ status: 'ready', source: 'network' });
  });
});

describe('rollbackPack', () => {
  it('points the manifest back at an earlier version and logs it', async () => {
    await publishPack(deps(), { actor: publisher.id });
    const v1 = storage.manifest()!;
    await t.db.query(`update public.buildings set name = 'v2 name' where id = 'b-north'`);
    await publishPack(deps(), { actor: publisher.id });

    const result = await rollbackPack(deps(), { actor: publisher.id, toVersion: 1 });
    expect(result).toMatchObject({ ok: true, version: 1 });
    expect(storage.manifest()).toEqual({ ...v1, publishedAt: storage.manifest()!.publishedAt });
    expect(await versions()).toEqual([
      { version: 1, status: 'live' },
      { version: 2, status: 'rolled_back' },
    ]);
    const audit = await t.db.query(`select action from public.audit_log where action = 'rollback'`);
    expect(audit.rows).toHaveLength(1);
  });

  it('refuses an unknown version and changes nothing', async () => {
    await publishPack(deps(), { actor: publisher.id });
    expect(await rollbackPack(deps(), { actor: publisher.id, toVersion: 7 })).toMatchObject({
      ok: false,
      reason: 'unknown_version',
    });
    expect(await versions()).toEqual([{ version: 1, status: 'live' }]);
  });

  it('refuses when the old pack file is missing from storage', async () => {
    await publishPack(deps(), { actor: publisher.id });
    await t.db.query(`update public.buildings set name = 'v2' where id = 'b-north'`);
    await publishPack(deps(), { actor: publisher.id });
    storage.files.delete('campus-pack-v1.json.gz');
    expect(await rollbackPack(deps(), { actor: publisher.id, toVersion: 1 })).toMatchObject({
      ok: false,
      reason: 'file_missing',
    });
    expect(storage.manifest()!.version).toBe(2);
  });

  it('refuses to "roll back" to the version that is already live', async () => {
    await publishPack(deps(), { actor: publisher.id });
    expect(await rollbackPack(deps(), { actor: publisher.id, toVersion: 1 })).toMatchObject({
      ok: false,
      reason: 'already_live',
    });
  });
});
