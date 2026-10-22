/**
 * OpenStreetMap -> campus records (spec §7 import, step 2).
 * Pure: takes Overpass JSON, returns buildings, walkway nodes and edges,
 * entrances and places, plus a report. Nothing is written anywhere.
 *
 * Rules (decisions.md):
 * - every walkway point becomes a node, so drawn routes follow the real path
 *   shape; points within 1 m are merged (spec);
 * - building height: `height`, else `building:levels` × 3.5 m, else 7 m for
 *   display only; floors only when OSM says so (never invented);
 * - block number only from OSM `ref` (names are not parsed: no guessing);
 * - access: private/no -> restricted; everything else public;
 * - step-free is never guessed (stairs are known not step-free).
 */
import { distanceM, type LngLat } from '../../core/geo/distance';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}
export interface OsmData {
  elements: OsmElement[];
}

export type EdgeKind = 'road' | 'footway' | 'covered' | 'stairs';
export type Access = 'public' | 'restricted';

export interface OsmBuilding {
  osmId: string;
  name: string;
  blockNo?: string;
  category: string;
  footprint: LngLat[][];
  heightM: number;
  floors?: number;
  /** False when `name` is a placeholder ("Unnamed building …"): never show it as a real name. */
  nameFromOsm: boolean;
  /** False when `heightM` is only a drawing default, not OSM data. */
  heightFromOsm: boolean;
}
export interface OsmNode {
  osmId: string;
  point: LngLat;
}
export interface OsmEdge {
  osmId: string;
  from: string;
  to: string;
  kind: EdgeKind;
  lengthM: number;
  access: Access;
  stepFree: boolean | null;
}
export interface OsmEntrance {
  osmId: string;
  /** Only from the OSM `name` tag. */
  name?: string;
  buildingOsmId: string | null;
  nodeOsmId: string;
  point: LngLat;
  kind: 'main' | 'side' | 'gate' | 'service';
  access: Access;
}
export interface OsmPlace {
  osmId: string;
  name: string;
  category: string;
  point: LngLat;
  buildingOsmId?: string;
  nodeOsmId?: string;
}
export interface ConvertReport {
  buildings: number;
  walkwayNodes: number;
  walkwayEdges: number;
  entrances: number;
  places: number;
  mergedNodes: number;
  outsideBoundary: number;
  unnamedPlaces: number;
  placesWithoutWalkway: number;
  entrancesNotOnWalkway: number;
  buildingsWithoutName: number;
}
export interface ConvertResult {
  buildings: OsmBuilding[];
  nodes: OsmNode[];
  edges: OsmEdge[];
  entrances: OsmEntrance[];
  places: OsmPlace[];
  report: ConvertReport;
}

export interface ConvertOptions {
  /** Campus boundary ring (closed, [lng, lat]). Anything outside is skipped. */
  boundary: LngLat[];
}

const WALKABLE = new Set([
  'footway',
  'path',
  'pedestrian',
  'steps',
  'corridor',
  'living_street',
  'service',
  'residential',
  'unclassified',
  'tertiary',
  'secondary',
  'primary',
  'track',
  'cycleway',
]);
const FOOTWAY_KINDS = new Set(['footway', 'path', 'pedestrian', 'corridor']);
const MERGE_DISTANCE_M = 1;
const PLACE_LINK_MAX_M = 30;
const METERS_PER_LEVEL = 3.5;
const DEFAULT_HEIGHT_M = 7;

const PLACE_KEYS = ['amenity', 'shop', 'office', 'healthcare', 'leisure', 'tourism'];
const CATEGORY: Record<string, string> = {
  cafe: 'food',
  restaurant: 'food',
  fast_food: 'food',
  food_court: 'food',
  canteen: 'food',
  atm: 'atm',
  bank: 'bank',
  toilets: 'washroom',
  library: 'library',
  hospital: 'medical',
  clinic: 'medical',
  doctors: 'medical',
  pharmacy: 'medical',
};
const BUILDING_CATEGORY: Record<string, string> = {
  university: 'academic',
  college: 'academic',
  school: 'academic',
  dormitory: 'hostel',
};

export function pointInRing([x, y]: LngLat, ring: readonly LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i] as LngLat;
    const [xj, yj] = ring[j] as LngLat;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function accessOf(tags: Record<string, string>): Access {
  const foot = tags.foot;
  if (foot === 'yes' || foot === 'designated' || foot === 'permissive') return 'public';
  const restricted = ['private', 'no'];
  return restricted.includes(tags.access ?? '') || restricted.includes(foot ?? '')
    ? 'restricted'
    : 'public';
}

function edgeKindOf(tags: Record<string, string>): EdgeKind {
  if (tags.highway === 'steps') return 'stairs';
  if (tags.covered === 'yes' || tags.tunnel === 'building_passage') return 'covered';
  return FOOTWAY_KINDS.has(tags.highway ?? '') ? 'footway' : 'road';
}

const parseNumber = (value: string | undefined) => {
  const n = Number.parseFloat((value ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function convertOsm(osm: OsmData, { boundary }: ConvertOptions): ConvertResult {
  const report: ConvertReport = {
    buildings: 0,
    walkwayNodes: 0,
    walkwayEdges: 0,
    entrances: 0,
    places: 0,
    mergedNodes: 0,
    outsideBoundary: 0,
    unnamedPlaces: 0,
    placesWithoutWalkway: 0,
    entrancesNotOnWalkway: 0,
    buildingsWithoutName: 0,
  };
  const nodes = new Map<number, OsmElement>();
  const ways: OsmElement[] = [];
  for (const e of osm.elements) {
    if (e.type === 'node' && e.lat !== undefined && e.lon !== undefined) nodes.set(e.id, e);
    else if (e.type === 'way') ways.push(e);
  }
  const point = (id: number): LngLat | undefined => {
    const n = nodes.get(id);
    return n && n.lon !== undefined && n.lat !== undefined ? [n.lon, n.lat] : undefined;
  };
  const inside = (p: LngLat) => pointInRing(p, boundary);

  // ---------- buildings ----------
  const buildings: OsmBuilding[] = [];
  const buildingWayOfNode = new Map<number, string>();
  for (const way of ways) {
    const tags = way.tags ?? {};
    if (!tags.building || tags.building === 'no') continue;
    const ring = (way.nodes ?? []).map(point);
    if (
      ring.length < 4 ||
      ring.some((p) => p === undefined) ||
      way.nodes?.[0] !== way.nodes?.at(-1)
    )
      continue;
    const footprint = ring as LngLat[];
    const centroid: LngLat = [
      footprint.slice(0, -1).reduce((s, p) => s + p[0], 0) / (footprint.length - 1),
      footprint.slice(0, -1).reduce((s, p) => s + p[1], 0) / (footprint.length - 1),
    ];
    if (!inside(centroid)) {
      report.outsideBoundary++;
      continue;
    }
    const levels = parseNumber(tags['building:levels']);
    const osmId = `way/${way.id}`;
    if (!tags.name) report.buildingsWithoutName++;
    buildings.push({
      osmId,
      name: tags.name ?? (tags.ref ? `Building ${tags.ref}` : `Unnamed building ${way.id}`),
      ...(tags.ref !== undefined && { blockNo: tags.ref }),
      category: BUILDING_CATEGORY[tags.building] ?? 'building',
      footprint: [footprint],
      heightM: parseNumber(tags.height) ?? (levels ? levels * METERS_PER_LEVEL : DEFAULT_HEIGHT_M),
      ...(levels !== undefined && { floors: Math.round(levels) }),
      nameFromOsm: tags.name !== undefined || tags.ref !== undefined,
      heightFromOsm: parseNumber(tags.height) !== undefined || !!levels,
    });
    for (const n of way.nodes ?? []) buildingWayOfNode.set(n, osmId);
  }

  // ---------- walkways ----------
  const walkways = ways.filter((w) => {
    const tags = w.tags ?? {};
    if (!WALKABLE.has(tags.highway ?? '')) return false;
    if (tags.foot === 'no' || (tags.access === 'no' && tags.foot !== 'yes')) return false;
    return (w.nodes ?? []).some((n) => {
      const p = point(n);
      return p !== undefined && inside(p);
    });
  });

  // Merge walkway points within 1 m of each other (grid buckets keep it fast).
  const canonical = new Map<number, number>();
  const kept: number[] = [];
  const grid = new Map<string, number[]>();
  const CELL = 0.00002; // ~2 m
  for (const way of walkways) {
    for (const id of way.nodes ?? []) {
      if (canonical.has(id)) continue;
      const p = point(id);
      if (!p) continue;
      const gx = Math.floor(p[0] / CELL);
      const gy = Math.floor(p[1] / CELL);
      let match: number | undefined;
      for (let dx = -1; dx <= 1 && match === undefined; dx++) {
        for (let dy = -1; dy <= 1 && match === undefined; dy++) {
          match = grid
            .get(`${gx + dx}:${gy + dy}`)
            ?.find((k) => distanceM(point(k) as LngLat, p) < MERGE_DISTANCE_M);
        }
      }
      if (match !== undefined) {
        canonical.set(id, match);
        report.mergedNodes++;
      } else {
        canonical.set(id, id);
        kept.push(id);
        const key = `${gx}:${gy}`;
        grid.set(key, [...(grid.get(key) ?? []), id]);
      }
    }
  }
  const nodeOut: OsmNode[] = kept.map((id) => ({
    osmId: `node/${id}`,
    point: point(id) as LngLat,
  }));

  const edges: OsmEdge[] = [];
  for (const way of walkways) {
    const tags = way.tags ?? {};
    const ids = (way.nodes ?? [])
      .map((n) => canonical.get(n))
      .filter((n): n is number => n !== undefined);
    const kind = edgeKindOf(tags);
    for (let i = 0; i + 1 < ids.length; i++) {
      const a = ids[i] as number;
      const b = ids[i + 1] as number;
      if (a === b) continue;
      edges.push({
        osmId: `way/${way.id}#${i}`,
        from: `node/${a}`,
        to: `node/${b}`,
        kind,
        lengthM: Math.ceil(distanceM(point(a) as LngLat, point(b) as LngLat) * 10) / 10,
        access: accessOf(tags),
        stepFree: kind === 'stairs' ? false : null,
      });
    }
  }
  const walkwayNodes = new Set(kept);

  // ---------- entrances and gates ----------
  const entrances: OsmEntrance[] = [];
  for (const n of nodes.values()) {
    const tags = n.tags ?? {};
    const isGate =
      tags.barrier === 'gate' || tags.barrier === 'entrance' || tags.entrance === 'gate';
    if (!isGate && !tags.entrance) continue;
    const p = point(n.id) as LngLat;
    if (!inside(p)) {
      report.outsideBoundary++;
      continue;
    }
    const nodeId = canonical.get(n.id);
    if (nodeId === undefined || !walkwayNodes.has(nodeId)) {
      report.entrancesNotOnWalkway++;
      continue;
    }
    const building = buildingWayOfNode.get(n.id) ?? null;
    entrances.push({
      osmId: `node/${n.id}`,
      ...(tags.name !== undefined && { name: tags.name }),
      buildingOsmId: building,
      nodeOsmId: `node/${nodeId}`,
      point: p,
      kind:
        building === null
          ? 'gate'
          : tags.entrance === 'main'
            ? 'main'
            : tags.entrance === 'service'
              ? 'service'
              : 'side',
      access: accessOf(tags),
    });
  }

  // ---------- places ----------
  const places: OsmPlace[] = [];
  for (const n of nodes.values()) {
    const tags = n.tags ?? {};
    const key = PLACE_KEYS.find((k) => tags[k] !== undefined);
    if (!key || tags.entrance || tags.barrier) continue;
    const p = point(n.id) as LngLat;
    if (!inside(p)) {
      report.outsideBoundary++;
      continue;
    }
    if (!tags.name) {
      report.unnamedPlaces++;
      continue;
    }
    const value = tags[key] as string;
    const category = CATEGORY[value] ?? (key === 'shop' ? 'shop' : value);
    const building = buildings.find((b) => pointInRing(p, b.footprint[0] as LngLat[]));
    if (building) {
      places.push({
        osmId: `node/${n.id}`,
        name: tags.name,
        category,
        point: p,
        buildingOsmId: building.osmId,
      });
      continue;
    }
    let nearest: { id: number; d: number } | undefined;
    for (const id of kept) {
      const d = distanceM(p, point(id) as LngLat);
      if (d <= PLACE_LINK_MAX_M && (!nearest || d < nearest.d)) nearest = { id, d };
    }
    if (!nearest) {
      report.placesWithoutWalkway++;
      continue;
    }
    places.push({
      osmId: `node/${n.id}`,
      name: tags.name,
      category,
      point: p,
      nodeOsmId: `node/${nearest.id}`,
    });
  }

  Object.assign(report, {
    buildings: buildings.length,
    walkwayNodes: nodeOut.length,
    walkwayEdges: edges.length,
    entrances: entrances.length,
    places: places.length,
  });
  return { buildings, nodes: nodeOut, edges, entrances, places, report };
}
