/**
 * Campus pack → GeoJSON for the map. Pure, so it is tested without a map.
 * Certainty travels with the shapes: unverified walkways and route stretches
 * are drawn dashed.
 */
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import type { RouteResult } from '../../core/routing/route';

interface Feature<G, P> {
  type: 'Feature';
  id?: number;
  geometry: G;
  properties: P;
}
interface Collection<G, P> {
  type: 'FeatureCollection';
  features: Feature<G, P>[];
}
type Polygon = { type: 'Polygon'; coordinates: LngLat[][] };
type Line = { type: 'LineString'; coordinates: LngLat[] };
type Point = { type: 'Point'; coordinates: LngLat };

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function buildingsGeoJson(
  pack: CampusPack,
): Collection<
  Polygon,
  { id: string; height: number; tone: number; blockNo: string; verified: boolean }
> {
  return {
    type: 'FeatureCollection',
    features: pack.buildings.map((b, i) => ({
      type: 'Feature',
      id: i + 1, // numeric ids let the map highlight the chosen building cheaply
      geometry: { type: 'Polygon', coordinates: b.footprint as LngLat[][] },
      properties: {
        id: b.id,
        height: b.heightM ?? (b.floors ?? 3) * 3.5,
        tone: hash(b.id) % 3,
        blockNo: b.blockNo ?? '',
        verified: b.verificationStatus === 'field_verified',
      },
    })),
  };
}

export function walkwaysGeoJson(
  pack: CampusPack,
): Collection<Line, { id: string; verified: boolean }> {
  const at = new Map(pack.pathNodes.map((n) => [n.id, n.point]));
  return {
    type: 'FeatureCollection',
    features: pack.pathEdges.flatMap((e) => {
      const a = at.get(e.from);
      const b = at.get(e.to);
      if (!a || !b) return [];
      return [
        {
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates: [a, b] },
          properties: { id: e.id, verified: e.verificationStatus === 'field_verified' },
        },
      ];
    }),
  };
}

export function lawnsGeoJson(lawns: LngLat[][]): Collection<Polygon, Record<string, never>> {
  return {
    type: 'FeatureCollection',
    features: lawns.map((ring) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...ring, ring[0] as LngLat]] },
      properties: {},
    })),
  };
}

/** Deterministic tree crowns (octagons lifted off the ground) scattered over the lawns. */
export function treesGeoJson(
  lawns: LngLat[][],
): Collection<Polygon, { base: number; height: number }> {
  let seed = 12_345;
  const rnd = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const mPerDegLat = 110_540;
  const mPerDegLng = 111_320;
  const features: Feature<Polygon, { base: number; height: number }>[] = [];
  for (const ring of lawns) {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const areaM2 = (x1 - x0) * mPerDegLng * (y1 - y0) * mPerDegLat;
    const count = Math.max(2, Math.min(14, Math.round(areaM2 / 260)));
    for (let i = 0; i < count; i++) {
      const r = 2.2 + rnd() * 1.4;
      const c: LngLat = [
        x0 + r / mPerDegLng + rnd() * Math.max(0, x1 - x0 - (2 * r) / mPerDegLng),
        y0 + r / mPerDegLat + rnd() * Math.max(0, y1 - y0 - (2 * r) / mPerDegLat),
      ];
      const octagon: LngLat[] = Array.from({ length: 9 }, (_, k) => {
        const a = ((k % 8) / 8) * Math.PI * 2;
        return [c[0] + (Math.cos(a) * r) / mPerDegLng, c[1] + (Math.sin(a) * r) / mPerDegLat];
      });
      const base = 2 + rnd() * 1.5;
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [octagon] },
        properties: { base, height: base + 4 + rnd() * 4 },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export function pointsGeoJson<P>(points: { point: LngLat; properties: P }[]): Collection<Point, P> {
  return {
    type: 'FeatureCollection',
    features: points.map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: p.point },
      properties: p.properties,
    })),
  };
}

type RouteOk = Extract<RouteResult, { ok: true }>;

/** The route as stretches: verified walkway (solid) or not checked yet (dashed). */
export function routeGeoJson(
  pack: CampusPack,
  route: RouteOk,
): Collection<Line, { verified: boolean }> {
  const at = new Map(pack.pathNodes.map((n) => [n.id, n.point]));
  const edges = new Map(pack.pathEdges.map((e) => [e.id, e]));
  const features: Feature<Line, { verified: boolean }>[] = [];
  const push = (coords: LngLat[], verified: boolean) => {
    const last = features.at(-1);
    if (last && last.properties.verified === verified)
      last.geometry.coordinates.push(...coords.slice(1));
    else
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: { verified },
      });
  };
  // From where you are to the first walkway node (a straight hop): not a checked path.
  const firstNode = route.nodeIds[0] !== undefined ? at.get(route.nodeIds[0]) : undefined;
  const lead: LngLat[] = [];
  for (const p of route.path) {
    lead.push(p);
    if (firstNode && p[0] === firstNode[0] && p[1] === firstNode[1]) break;
  }
  if (lead.length > 1) push(lead, false);
  for (let i = 0; i < route.edgeIds.length; i++) {
    const fromId = route.nodeIds[i];
    const toId = route.nodeIds[i + 1];
    const edgeId = route.edgeIds[i];
    if (fromId === undefined || toId === undefined || edgeId === undefined) continue;
    const a = at.get(fromId);
    const b = at.get(toId);
    const edge = edges.get(edgeId);
    if (a && b) push([a, b], edge?.verificationStatus === 'field_verified');
  }
  return { type: 'FeatureCollection', features };
}
