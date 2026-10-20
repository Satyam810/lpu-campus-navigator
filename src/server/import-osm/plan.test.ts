import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertOsm, type OsmData } from './convert';
import { planImport, recordId, type ExistingRecord } from './plan';

const osm = JSON.parse(readFileSync('tests/fixtures/osm/fixture-osm.json', 'utf8')) as OsmData;
const BOUNDARY: [number, number][] = [
  [0, 0],
  [0.01, 0],
  [0.01, 0.009],
  [0, 0.009],
  [0, 0],
];
const features = convertOsm(osm, { boundary: BOUNDARY });

/** The database as it would look right after a first import. */
function afterFirstImport(): ExistingRecord[] {
  return planImport(features, []).inserts.map((i) => ({
    table: i.table,
    id: i.id,
    osmId: i.osmId,
    verificationStatus: 'unverified',
    lockedFields: [],
    fields: structuredClone(i.fields),
  }));
}
const find = (records: ExistingRecord[], osmId: string, table = 'buildings') =>
  records.find((r) => r.osmId === osmId && r.table === table)!;

describe('planImport: first import', () => {
  const plan = planImport(features, []);

  it('adds everything as new, unverified, OSM-sourced records with stable ids', () => {
    expect(plan.report.added).toEqual({
      buildings: 1,
      path_nodes: 8,
      path_edges: 7,
      entrances: 2,
      places: 2,
    });
    expect(plan.updates).toEqual([]);
    expect(plan.reviews).toEqual([]);
    expect(recordId('way/100#1')).toBe('osm-way-100-1');
  });

  it('inserts in an order that satisfies references (nodes before edges, buildings before entrances)', () => {
    const order = [...new Set(plan.inserts.map((i) => i.table))];
    expect(order).toEqual(['path_nodes', 'buildings', 'path_edges', 'entrances', 'places']);
  });

  it('links records by id', () => {
    const edge = plan.inserts.find((i) => i.osmId === 'way/106#0')!;
    expect(edge.fields).toMatchObject({ from_node: 'osm-node-2', to_node: 'osm-node-17' });
    const entrance = plan.inserts.find((i) => i.table === 'entrances' && i.osmId === 'node/10')!;
    expect(entrance.fields).toMatchObject({ building_id: 'osm-way-104', node_id: 'osm-node-10' });
  });
});

describe('planImport: re-import (non-destructive, spec §7)', () => {
  it('re-importing the same data changes nothing', () => {
    const plan = planImport(features, afterFirstImport());
    expect(plan.inserts).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.reviews).toEqual([]);
  });

  it('updates unverified records whose OSM data changed', () => {
    const existing = afterFirstImport();
    find(existing, 'way/104').fields.name = 'Old Name';
    const plan = planImport(features, existing);
    expect(plan.updates).toEqual([
      expect.objectContaining({
        table: 'buildings',
        id: 'osm-way-104',
        changes: { name: 'Fixture OSM Block' },
      }),
    ]);
  });

  it('never overwrites a field fixed by hand (locked)', () => {
    const existing = afterFirstImport();
    const building = find(existing, 'way/104');
    building.fields.name = 'Block 9 (fixed by admin)';
    building.lockedFields = ['name'];
    const plan = planImport(features, existing);
    expect(plan.updates).toEqual([]);
    expect(plan.report.keptManualFixes).toBe(1);
  });

  it('never changes a verified record; the difference becomes a review item', () => {
    const existing = afterFirstImport();
    const building = find(existing, 'way/104');
    building.fields.name = 'Verified Name';
    building.verificationStatus = 'field_verified';
    const plan = planImport(features, existing);
    expect(plan.updates).toEqual([]);
    expect(plan.reviews).toEqual([
      expect.objectContaining({
        table: 'buildings',
        id: 'osm-way-104',
        kind: 'import_changed',
        payload: { name: { current: 'Verified Name', osm: 'Fixture OSM Block' } },
      }),
    ]);
  });

  it('disputed records are treated like verified ones (review, not overwrite)', () => {
    const existing = afterFirstImport();
    const building = find(existing, 'way/104');
    building.fields.name = 'Disputed Name';
    building.verificationStatus = 'disputed';
    expect(planImport(features, existing).updates).toEqual([]);
  });

  it('never deletes: records missing from OSM are flagged for review', () => {
    const existing = afterFirstImport();
    existing.push({
      table: 'places',
      id: 'osm-node-999',
      osmId: 'node/999',
      verificationStatus: 'unverified',
      lockedFields: [],
      fields: { name: 'Fixture Gone Cafe' },
    });
    const plan = planImport(features, existing);
    expect(plan.reviews).toEqual([
      expect.objectContaining({ id: 'osm-node-999', kind: 'missing_in_osm' }),
    ]);
    expect(plan.report.missingInOsm).toBe(1);
    expect(JSON.stringify(plan)).not.toMatch(/delete/i);
  });

  it('small coordinate noise (under 0.5 m) is not a change', () => {
    const existing = afterFirstImport();
    const node = find(existing, 'node/4', 'path_nodes');
    const [lng, lat] = node.fields.point as [number, number];
    node.fields.point = [lng + 0.000001, lat];
    expect(planImport(features, existing).updates).toEqual([]);
  });

  it('a walkway point used by a verified path is not moved; it becomes a review item', () => {
    const existing = afterFirstImport();
    const node = find(existing, 'node/4', 'path_nodes');
    node.fields.point = [0.0049, 0.003];
    find(existing, 'way/101#0', 'path_edges').verificationStatus = 'field_verified';
    const plan = planImport(features, existing);
    expect(plan.updates.filter((u) => u.table === 'path_nodes')).toEqual([]);
    expect(plan.reviews).toEqual([
      expect.objectContaining({ table: 'path_nodes', id: 'osm-node-4' }),
    ]);
  });

  it('a walkway point not used by verified data is updated', () => {
    const existing = afterFirstImport();
    find(existing, 'node/4', 'path_nodes').fields.point = [0.0049, 0.003];
    expect(planImport(features, existing).updates).toEqual([
      expect.objectContaining({ table: 'path_nodes', id: 'osm-node-4' }),
    ]);
  });

  it('matches records by OSM id even when they were created by hand with another id', () => {
    const existing = afterFirstImport().map((r) =>
      r.osmId === 'way/104' ? { ...r, id: 'b-manual-34' } : r,
    );
    const plan = planImport(features, existing);
    expect(plan.inserts).toEqual([]);
    const entrance = existing.find((r) => r.table === 'entrances' && r.osmId === 'node/10')!;
    expect(entrance.fields.building_id).toBe('osm-way-104'); // existing row still points to old id…
    // …so the plan updates every reference (the entrance and the place inside) to the real id.
    expect(plan.updates).toEqual([
      expect.objectContaining({ table: 'entrances', changes: { building_id: 'b-manual-34' } }),
      expect.objectContaining({ table: 'places', changes: { building_id: 'b-manual-34' } }),
    ]);
  });
});
