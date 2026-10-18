/**
 * Decides what an OSM import would change (spec §7 steps 3–5). Pure: it
 * compares converted OSM features with the current database records and
 * returns inserts, updates and review items. It never deletes.
 *
 * - New OSM elements -> inserted as unverified, OSM-sourced records.
 * - Unverified records -> updated, except fields in `locked_fields` (fixed by hand).
 * - Verified or disputed records -> never changed; differences become review items.
 * - Records whose OSM element disappeared -> flagged for review, never deleted.
 * - Walkway points used by verified paths or entrances -> not moved; review item.
 */
import { distanceM, type LngLat } from '../../core/geo/distance';
import type { ConvertResult } from './convert';

export type ImportTable = 'path_nodes' | 'buildings' | 'path_edges' | 'entrances' | 'places';
/** Insert order that satisfies foreign keys. */
export const TABLE_ORDER: readonly ImportTable[] = [
  'path_nodes',
  'buildings',
  'path_edges',
  'entrances',
  'places',
];

export type Fields = Record<string, unknown>;

export interface ExistingRecord {
  table: ImportTable;
  id: string;
  osmId: string;
  /** Path nodes have no verification status; use 'unverified'. */
  verificationStatus: 'unverified' | 'field_verified' | 'disputed';
  lockedFields: string[];
  fields: Fields;
}

export interface PlannedInsert {
  table: ImportTable;
  id: string;
  osmId: string;
  fields: Fields;
}
export interface PlannedUpdate {
  table: ImportTable;
  id: string;
  changes: Fields;
}
export interface PlannedReview {
  table: ImportTable;
  id: string;
  kind: 'import_changed' | 'missing_in_osm';
  payload: Record<string, unknown>;
}
type Counts = Record<ImportTable, number>;
export interface ImportPlan {
  inserts: PlannedInsert[];
  updates: PlannedUpdate[];
  reviews: PlannedReview[];
  report: {
    added: Counts;
    updated: Counts;
    keptManualFixes: number;
    reviewChanged: number;
    missingInOsm: number;
  };
}

/** "way/100#1" -> "osm-way-100-1" (a valid pack id). */
export const recordId = (osmId: string) => `osm-${osmId.replace(/[^A-Za-z0-9]+/g, '-')}`;

const POINT_TOLERANCE_M = 0.5;
const zero = (): Counts => ({
  path_nodes: 0,
  buildings: 0,
  path_edges: 0,
  entrances: 0,
  places: 0,
});

const isPoint = (v: unknown): v is LngLat =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number');

function same(a: unknown, b: unknown): boolean {
  if ((a === undefined || a === null) && (b === undefined || b === null)) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.05;
  if (isPoint(a) && isPoint(b)) return distanceM(a, b) < POINT_TOLERANCE_M;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((x, i) => same(x, b[i]));
  return a === b;
}

export function planImport(
  features: ConvertResult,
  existing: readonly ExistingRecord[],
): ImportPlan {
  const plan: ImportPlan = {
    inserts: [],
    updates: [],
    reviews: [],
    report: {
      added: zero(),
      updated: zero(),
      keptManualFixes: 0,
      reviewChanged: 0,
      missingInOsm: 0,
    },
  };
  const byOsm = new Map(existing.map((r) => [`${r.table}|${r.osmId}`, r]));
  const idFor = (table: ImportTable, osmId: string) =>
    byOsm.get(`${table}|${osmId}`)?.id ?? recordId(osmId);
  const seen = new Set<string>();

  // Nodes used by verified paths/entrances must not move.
  const protectedNodes = new Set<string>();
  for (const r of existing) {
    if (r.verificationStatus === 'unverified') continue;
    for (const key of ['from_node', 'to_node', 'node_id']) {
      if (typeof r.fields[key] === 'string') protectedNodes.add(r.fields[key]);
    }
  }

  const desired: { table: ImportTable; osmId: string; fields: Fields }[] = [
    ...features.nodes.map((n) => ({
      table: 'path_nodes' as const,
      osmId: n.osmId,
      fields: { point: n.point },
    })),
    ...features.buildings.map((b) => ({
      table: 'buildings' as const,
      osmId: b.osmId,
      fields: {
        name: b.name,
        block_no: b.blockNo ?? null,
        category: b.category,
        footprint: b.footprint,
        height_m: b.heightM,
        floors: b.floors ?? null,
      },
    })),
    ...features.edges.map((e) => ({
      table: 'path_edges' as const,
      osmId: e.osmId,
      fields: {
        from_node: idFor('path_nodes', e.from),
        to_node: idFor('path_nodes', e.to),
        kind: e.kind,
        length_m: e.lengthM,
        access: e.access,
        step_free: e.stepFree,
      },
    })),
    ...features.entrances.map((e) => ({
      table: 'entrances' as const,
      osmId: e.osmId,
      fields: {
        building_id: e.buildingOsmId === null ? null : idFor('buildings', e.buildingOsmId),
        node_id: idFor('path_nodes', e.nodeOsmId),
        point: e.point,
        kind: e.kind,
        access: e.access,
      },
    })),
    ...features.places.map((p) => ({
      table: 'places' as const,
      osmId: p.osmId,
      fields: {
        name: p.name,
        category: p.category,
        point: p.point,
        building_id: p.buildingOsmId === undefined ? null : idFor('buildings', p.buildingOsmId),
        node_id: p.nodeOsmId === undefined ? null : idFor('path_nodes', p.nodeOsmId),
      },
    })),
  ];

  for (const item of desired) {
    const key = `${item.table}|${item.osmId}`;
    seen.add(key);
    const current = byOsm.get(key);
    if (!current) {
      plan.inserts.push({
        table: item.table,
        id: recordId(item.osmId),
        osmId: item.osmId,
        fields: item.fields,
      });
      plan.report.added[item.table]++;
      continue;
    }
    const differing = Object.keys(item.fields).filter(
      (f) => !same(current.fields[f], item.fields[f]),
    );
    if (differing.length === 0) continue;

    const frozen =
      current.verificationStatus !== 'unverified' ||
      (item.table === 'path_nodes' && protectedNodes.has(current.id));
    if (frozen) {
      plan.reviews.push({
        table: item.table,
        id: current.id,
        kind: 'import_changed',
        payload: Object.fromEntries(
          differing.map((f) => [f, { current: current.fields[f], osm: item.fields[f] }]),
        ),
      });
      plan.report.reviewChanged++;
      continue;
    }
    const changes = Object.fromEntries(
      differing.filter((f) => !current.lockedFields.includes(f)).map((f) => [f, item.fields[f]]),
    );
    plan.report.keptManualFixes += differing.length - Object.keys(changes).length;
    if (Object.keys(changes).length > 0) {
      plan.updates.push({ table: item.table, id: current.id, changes });
      plan.report.updated[item.table]++;
    }
  }

  for (const r of existing) {
    if (seen.has(`${r.table}|${r.osmId}`)) continue;
    plan.reviews.push({
      table: r.table,
      id: r.id,
      kind: 'missing_in_osm',
      payload: { osmId: r.osmId },
    });
    plan.report.missingInOsm++;
  }

  plan.inserts.sort((a, b) => TABLE_ORDER.indexOf(a.table) - TABLE_ORDER.indexOf(b.table));
  return plan;
}
