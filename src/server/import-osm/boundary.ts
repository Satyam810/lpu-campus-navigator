/**
 * The campus boundary from OSM: a closed way, or a multipolygon relation whose
 * outer ways join into one ring. Pure.
 */
import type { LngLat } from '../../core/geo/distance';
import type { OsmData, OsmElement } from './convert';

export interface Boundary {
  osmId: string;
  name: string;
  ring: LngLat[];
  /** Approximate area in square metres. */
  areaM2: number;
  /** [minLng, minLat, maxLng, maxLat] */
  bbox: [number, number, number, number];
}

interface RelationElement extends OsmElement {
  members?: { type: string; ref: number; role: string }[];
}

export function ringArea(ring: readonly LngLat[]): number {
  const lat0 = ((ring[0]?.[1] ?? 0) * Math.PI) / 180;
  const mx = 111_320 * Math.cos(lat0);
  const my = 110_540;
  let sum = 0;
  for (let i = 0; i + 1 < ring.length; i++) {
    const [x1, y1] = ring[i] as LngLat;
    const [x2, y2] = ring[i + 1] as LngLat;
    sum += x1 * mx * (y2 * my) - x2 * mx * (y1 * my);
  }
  return Math.abs(sum / 2);
}

/** Joins way node lists end to end into one closed ring of node ids. */
function joinWays(ways: number[][]): number[] | undefined {
  const remaining = ways.map((w) => [...w]);
  const ring = remaining.shift();
  if (!ring) return undefined;
  while (remaining.length > 0) {
    const end = ring.at(-1);
    const i = remaining.findIndex((w) => w[0] === end || w.at(-1) === end);
    if (i === -1) return undefined;
    const next = remaining.splice(i, 1)[0] as number[];
    if (next[0] !== end) next.reverse();
    ring.push(...next.slice(1));
  }
  return ring[0] === ring.at(-1) ? ring : undefined;
}

/** Picks the largest closed boundary found in an Overpass response. */
export function boundaryFromOsm(osm: OsmData): Boundary | undefined {
  const nodes = new Map<number, LngLat>();
  const ways = new Map<number, OsmElement>();
  for (const e of osm.elements) {
    if (e.type === 'node' && e.lon !== undefined && e.lat !== undefined)
      nodes.set(e.id, [e.lon, e.lat]);
    if (e.type === 'way') ways.set(e.id, e);
  }
  const candidates: Boundary[] = [];
  const add = (osmId: string, name: string, ids: number[] | undefined) => {
    if (!ids || ids.length < 4) return;
    const ring = ids.map((id) => nodes.get(id));
    if (ring.some((p) => p === undefined)) return;
    const pts = ring as LngLat[];
    const lngs = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    candidates.push({
      osmId,
      name,
      ring: pts,
      areaM2: ringArea(pts),
      bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
    });
  };
  for (const e of osm.elements as RelationElement[]) {
    const name = e.tags?.name;
    if (!name) continue;
    if (e.type === 'way' && e.nodes && e.nodes[0] === e.nodes.at(-1))
      add(`way/${e.id}`, name, e.nodes);
    if (e.type === 'relation') {
      const outers = (e.members ?? [])
        .filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === ''))
        .map((m) => ways.get(m.ref)?.nodes)
        .filter((n): n is number[] => n !== undefined);
      add(`relation/${e.id}`, name, joinWays(outers));
    }
  }
  return candidates.sort((a, b) => b.areaM2 - a.areaM2)[0];
}

// ---------- manual boundary (drawn on satellite imagery, saved as GeoJSON) ----------

export interface ManualBoundary {
  source: string;
  name: string;
  ring: LngLat[];
  areaM2: number;
  bbox: [number, number, number, number];
}

export type ManualBoundaryResult =
  { ok: true; boundary: ManualBoundary } | { ok: false; error: string };

/** A campus is between these sizes; anything else is almost certainly a drawing mistake. */
const MIN_AREA_KM2 = 0.5;
const MAX_AREA_KM2 = 10;

type Coords = unknown;
interface GeoJsonLike {
  type?: string;
  coordinates?: Coords;
  geometry?: GeoJsonLike;
  features?: GeoJsonLike[];
}

/** All polygons (outer rings) found in a GeoJSON value. */
function outerRings(json: unknown): Coords[] {
  if (json === null || typeof json !== 'object') return [];
  const g = json as GeoJsonLike;
  if (g.type === 'FeatureCollection') return (g.features ?? []).flatMap(outerRings);
  if (g.type === 'Feature') return outerRings(g.geometry);
  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) return [g.coordinates[0]];
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
    return g.coordinates.map((poly: unknown) => (Array.isArray(poly) ? poly[0] : undefined));
  }
  return [];
}

function crosses(a: LngLat, b: LngLat, c: LngLat, d: LngLat): boolean {
  const o = (p: LngLat, q: LngLat, r: LngLat) =>
    Math.sign((q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]));
  const [o1, o2, o3, o4] = [o(a, b, c), o(a, b, d), o(c, d, a), o(c, d, b)];
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

function selfCrossing(ring: readonly LngLat[]): boolean {
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (a && b && c && d && crosses(a, b, c, d)) return true;
    }
  }
  return false;
}

/** Reads and checks a hand-drawn campus boundary. Uses the largest polygon in the file. */
export function boundaryFromGeoJson(
  json: unknown,
  source: string,
  name = 'Lovely Professional University',
): ManualBoundaryResult {
  const candidates: ManualBoundary[] = [];
  let problem = 'No polygon found in the file.';
  for (const raw of outerRings(json)) {
    if (!Array.isArray(raw)) continue;
    const pts = raw.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2);
    if (
      !pts.every(
        ([lng, lat]) =>
          Number.isFinite(lng) &&
          Number.isFinite(lat) &&
          Math.abs(lng) <= 180 &&
          Math.abs(lat) <= 90,
      )
    ) {
      problem = 'The polygon has invalid coordinates (expected [longitude, latitude] in degrees).';
      continue;
    }
    const ring: LngLat[] = pts.map(([lng, lat]) => [lng, lat]);
    const first = ring[0];
    const last = ring.at(-1);
    if (first && last && (first[0] !== last[0] || first[1] !== last[1]))
      ring.push([first[0], first[1]]);
    if (ring.length < 4) {
      problem = 'The polygon needs at least 3 distinct corners.';
      continue;
    }
    if (selfCrossing(ring)) {
      problem = 'The polygon crosses itself; redraw it so the edges do not cross.';
      continue;
    }
    const lngs = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    candidates.push({
      source,
      name,
      ring,
      areaM2: ringArea(ring),
      bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
    });
  }
  const best = candidates.sort((a, b) => b.areaM2 - a.areaM2)[0];
  if (!best) return { ok: false, error: problem };
  const km2 = best.areaM2 / 1e6;
  if (km2 < MIN_AREA_KM2 || km2 > MAX_AREA_KM2) {
    return {
      ok: false,
      error: `The polygon covers ${km2.toFixed(2)} km²; a campus should be ${MIN_AREA_KM2}–${MAX_AREA_KM2} km².`,
    };
  }
  return { ok: true, boundary: best };
}
