/**
 * Admin label mode (Satyam, 2026-10-22): block numbers, names, categories,
 * nicknames and entrances added by an admin from memory, on top of the
 * OpenStreetMap shapes. Labels are never "verified"; only admins write them;
 * production refuses them like all campus data until backups work.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb, type TestUser } from './harness';

let t: TestDb;
let admin: TestUser;
let editor: TestUser;
let nobody: TestUser;
beforeEach(async () => {
  t = await createTestDb();
  admin = await t.createUser('admin');
  editor = await t.createUser('editor');
  nobody = await t.createUser(null);
});

const insertLabel = (fields = "'way/354755644', '34', null, 'academic'") =>
  `insert into public.building_labels (osm_id, block_no, name, category) values (${fields})`;

describe('building labels', () => {
  it('an admin labels a building: saved as approximate, from memory, with who and when', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    const { rows } = await t.db.query<{
      status: string;
      source: string;
      created_by: string;
    }>(`select status, source, created_by from public.building_labels`);
    expect(rows).toEqual([{ status: 'approximate', source: 'admin_memory', created_by: admin.id }]);
  });

  it('nobody else can label: editors, signed-up users and signed-out visitors are refused', async () => {
    for (const u of [editor, nobody]) {
      await expect(t.asUser(u, (tx) => tx.query(insertLabel()))).rejects.toThrow(
        /row-level security/,
      );
    }
    await expect(t.asAnon((tx) => tx.query(insertLabel()))).rejects.toThrow(
      /permission denied|row-level security/,
    );
  });

  it('a label can never be marked verified, nor claim another source', async () => {
    await expect(
      t.asUser(admin, (tx) =>
        tx.query(
          `insert into public.building_labels (osm_id, block_no, category, status) values ('way/1', '1', 'other', 'verified')`,
        ),
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.asUser(admin, (tx) =>
        tx.query(
          `insert into public.building_labels (osm_id, block_no, category, source) values ('way/1', '1', 'other', 'volunteer')`,
        ),
      ),
    ).rejects.toThrow(/check constraint/);
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    await expect(
      t.asUser(admin, (tx) => tx.query(`update public.building_labels set status = 'verified'`)),
    ).rejects.toThrow(/check constraint/);
  });

  it('needs a block number or a name, and a known category', async () => {
    await expect(
      t.asUser(admin, (tx) => tx.query(insertLabel("'way/2', null, null, 'academic'"))),
    ).rejects.toThrow(/check constraint/);
    await expect(
      t.asUser(admin, (tx) => tx.query(insertLabel("'way/2', '2', null, 'castle'"))),
    ).rejects.toThrow(/check constraint/);
  });

  it('everyone can read labels (shown as approximate), through one read-only function', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    const anon = await t.asAnon((tx) =>
      tx.query<{ labels: { buildings: { osmId: string; blockNo: string; status: string }[] } }>(
        `select public.campus_labels() as labels`,
      ),
    );
    expect(anon.rows[0]?.labels.buildings).toEqual([
      expect.objectContaining({ osmId: 'way/354755644', blockNo: '34', status: 'approximate' }),
    ]);
    // …but signed-out visitors still have no table access of their own.
    await expect(
      t.asAnon((tx) => tx.query(`select * from public.building_labels`)),
    ).rejects.toThrow(/permission denied/);
  });

  it('an admin edits and removes a label later; the change records who and when', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    const other = await t.createUser('admin');
    await t.asUser(other, (tx) =>
      tx.query(`update public.building_labels set name = 'Block 34 (Science)'`),
    );
    const { rows } = await t.db.query<{ updated_by: string; name: string }>(
      `select updated_by, name from public.building_labels`,
    );
    expect(rows[0]).toEqual({ updated_by: other.id, name: 'Block 34 (Science)' });
    await t.asUser(admin, (tx) => tx.query(`delete from public.building_labels`));
    expect((await t.db.query(`select 1 from public.building_labels`)).rows).toHaveLength(0);
  });

  it('only admins edit or delete (an editor update changes nothing)', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    await t.asUser(editor, (tx) => tx.query(`update public.building_labels set block_no = '99'`));
    await t.asUser(editor, (tx) => tx.query(`delete from public.building_labels`));
    const { rows } = await t.db.query<{ block_no: string }>(
      `select block_no from public.building_labels`,
    );
    expect(rows).toEqual([{ block_no: '34' }]);
  });
});

describe('entrance labels', () => {
  it('an admin marks an entrance on a labelled building; approximate, from memory', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    await t.asUser(admin, (tx) =>
      tx.query(
        `insert into public.entrance_labels (building_osm_id, point) values ('way/354755644', 'SRID=4326;POINT(75.7 31.25)')`,
      ),
    );
    const { rows } = await t.db.query<{ status: string; source: string }>(
      `select status, source from public.entrance_labels`,
    );
    expect(rows).toEqual([{ status: 'approximate', source: 'admin_memory' }]);
  });

  it('non-admins cannot mark entrances', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    await expect(
      t.asUser(editor, (tx) =>
        tx.query(
          `insert into public.entrance_labels (building_osm_id, point) values ('way/354755644', 'SRID=4326;POINT(75.7 31.25)')`,
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('removing a building label removes its entrances', async () => {
    await t.asUser(admin, (tx) => tx.query(insertLabel()));
    await t.asUser(admin, (tx) =>
      tx.query(
        `insert into public.entrance_labels (building_osm_id, point) values ('way/354755644', 'SRID=4326;POINT(75.7 31.25)')`,
      ),
    );
    await t.asUser(admin, (tx) => tx.query(`delete from public.building_labels`));
    expect((await t.db.query(`select 1 from public.entrance_labels`)).rows).toHaveLength(0);
  });
});

describe('production stays locked', () => {
  it('labels cannot be written to production until backups work (staging only for now)', async () => {
    await t.db.query(
      `update app.deployment set environment = 'production', backup_verified_at = null`,
    );
    await expect(t.asUser(admin, (tx) => tx.query(insertLabel()))).rejects.toThrow(/backup/i);
  });
});
