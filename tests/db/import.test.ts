/**
 * OSM import against a real database (spec §7; plan M4 "import never
 * overwrites manual fixes or verified rows").
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyImportPlan, readExistingRecords } from '../../src/server/import-osm/apply';
import { convertOsm, type OsmData } from '../../src/server/import-osm/convert';
import { planImport } from '../../src/server/import-osm/plan';
import { createTestDb, type TestDb } from './harness';

const BOUNDARY: [number, number][] = [
  [0, 0],
  [0.01, 0],
  [0.01, 0.009],
  [0, 0.009],
  [0, 0],
];
const original = JSON.parse(readFileSync('tests/fixtures/osm/fixture-osm.json', 'utf8')) as OsmData;

let t: TestDb;
beforeEach(async () => {
  t = await createTestDb();
});

async function runImport(osm: OsmData = original) {
  const features = convertOsm(osm, { boundary: BOUNDARY });
  return t.db.transaction(async (tx) => {
    const plan = planImport(features, await readExistingRecords(tx));
    await applyImportPlan(tx, plan);
    return plan;
  });
}
const renamed = (name: string) => {
  const osm = structuredClone(original);
  osm.elements.find((e) => e.type === 'way' && e.id === 104)!.tags!.name = name;
  return osm;
};
const buildingName = async () =>
  (await t.db.query<{ name: string }>(`select name from public.buildings where osm_id = 'way/104'`))
    .rows[0]?.name;

describe('OSM import into the database', () => {
  it('first import adds unverified, OSM-sourced records', async () => {
    const plan = await runImport();
    expect(plan.report.added).toEqual({
      buildings: 1,
      path_nodes: 8,
      path_edges: 7,
      entrances: 2,
      places: 2,
    });
    const rows = await t.db.query(`select verification_status, data_source from public.buildings`);
    expect(rows.rows).toEqual([{ verification_status: 'unverified', data_source: 'osm' }]);
  });

  it('is audited as an import and locks nothing', async () => {
    await runImport();
    const audit = await t.db.query(
      `select count(*)::int n from public.audit_log where action = 'import'`,
    );
    expect((audit.rows[0] as { n: number }).n).toBeGreaterThan(0);
    const locked = await t.db.query(
      `select count(*)::int n from public.buildings where cardinality(locked_fields) > 0`,
    );
    expect(locked.rows[0]).toEqual({ n: 0 });
  });

  it('running it again changes nothing', async () => {
    await runImport();
    const second = await runImport();
    expect(second.inserts).toEqual([]);
    expect(second.updates).toEqual([]);
    expect(second.reviews).toEqual([]);
  });

  it('updates an unverified record when OSM changes', async () => {
    await runImport();
    await runImport(renamed('Fixture OSM Block (new name)'));
    expect(await buildingName()).toBe('Fixture OSM Block (new name)');
  });

  it('keeps a name an editor fixed by hand, even when OSM changes it', async () => {
    await runImport();
    const editor = await t.createUser('editor');
    await t.asUser(editor, (tx) =>
      tx.query(`update public.buildings set name = 'Block 9 (fixed)' where osm_id = 'way/104'`),
    );
    const plan = await runImport(renamed('Something else'));
    expect(await buildingName()).toBe('Block 9 (fixed)');
    expect(plan.report.keptManualFixes).toBe(1);
  });

  it('never changes a verified record; creates a review item instead', async () => {
    await runImport();
    await t.db.query(
      `update public.buildings set verification_status = 'field_verified', verified_at = now() where osm_id = 'way/104'`,
    );
    await runImport(renamed('Changed in OSM'));
    expect(await buildingName()).toBe('Fixture OSM Block');
    const review = await t.db.query(
      `select kind, target_type from public.review_items where status = 'open'`,
    );
    expect(review.rows).toEqual([{ kind: 'import_changed', target_type: 'building' }]);
  });

  it('never deletes: an element removed from OSM is flagged and kept', async () => {
    await runImport();
    const without = structuredClone(original);
    without.elements = without.elements.filter((e) => !(e.type === 'node' && e.id === 11));
    await runImport(without);
    const cafe = await t.db.query(`select id from public.places where osm_id = 'node/11'`);
    expect(cafe.rows).toHaveLength(1);
    const review = await t.db.query(
      `select kind from public.review_items where target_type = 'place'`,
    );
    expect(review.rows).toEqual([{ kind: 'missing_in_osm' }]);
  });

  it('stores geometry correctly (round trip within 0.5 m)', async () => {
    await runImport();
    const r = await t.db.query<{ lng: number; lat: number }>(
      `select extensions.st_x(point) lng, extensions.st_y(point) lat from public.path_nodes where osm_id = 'node/4'`,
    );
    expect(r.rows[0]).toEqual({ lng: 0.005, lat: 0.003 });
  });
});
