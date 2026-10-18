import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});

describe('health_check (used every 30 min, keeps free projects active)', () => {
  it('can be called signed out and really queries the database', async () => {
    const result = await t.asAnon((tx) =>
      tx.query<{ r: { ok: boolean; liveVersion: number | null } }>(
        'select public.health_check() r',
      ),
    );
    expect(result.rows[0]?.r).toMatchObject({ ok: true, liveVersion: null });
  });

  it('reports the live pack version', async () => {
    await t.db.query(
      `insert into public.pack_versions (version, schema_version, file, sha256, size_bytes, status) values (3, 1, 'campus-pack-v3.json.gz', repeat('a', 64), 10, 'live')`,
    );
    const result = await t.asAnon((tx) =>
      tx.query<{ r: { liveVersion: number } }>('select public.health_check() r'),
    );
    expect(result.rows[0]?.r.liveVersion).toBe(3);
  });
});

describe('record_metric (server code only)', () => {
  it('signed-out and signed-in users cannot call it', async () => {
    await expect(
      t.asAnon((tx) => tx.query(`select app.record_metric('search', '')`)),
    ).rejects.toThrow(/permission denied/);
    const user = await t.createUser('admin');
    await expect(
      t.asUser(user, (tx) => tx.query(`select app.record_metric('search', '')`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('server code counts per India-time day; unknown metrics are refused', async () => {
    await t.db.query(`select app.record_metric('search', '')`);
    await t.db.query(`select app.record_metric('search', '')`);
    const rows = await t.db.query<{ value: string }>(
      `select value from public.metrics_daily where metric = 'search'`,
    );
    expect(Number(rows.rows[0]?.value)).toBe(2);
    await expect(t.db.query(`select app.record_metric('user_location', '')`)).rejects.toThrow(
      /unknown metric/,
    );
  });

  it('the packs storage bucket exists and is public (files written only by server code)', async () => {
    const bucket = await t.db.query(`select public from storage.buckets where id = 'packs'`);
    expect(bucket.rows).toEqual([{ public: true }]);
  });
});
