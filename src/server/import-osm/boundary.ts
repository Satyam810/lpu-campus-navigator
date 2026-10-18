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
