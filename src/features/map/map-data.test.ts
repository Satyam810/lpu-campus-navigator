import { describe, expect, it } from 'vitest';
import { buildRoutingGraph } from '../../core/routing/graph';
import { planRoute } from '../../core/routing/route';
import {
  SAMPLE_LAWNS,
  SAMPLE_START,
  sampleCampus,
  sampleToLngLat,
} from '../prototype/sample-campus';
import { buildingsGeoJson, routeGeoJson, treesGeoJson, walkwaysGeoJson } from './map-data';

const pack = sampleCampus();

describe('map data', () => {
  it('one extruded shape per building, with its height and a stable roof tone', () => {
    const fc = buildingsGeoJson(pack);
    expect(fc.features).toHaveLength(pack.buildings.length);
    const b34 = fc.features.find((f) => f.properties.id === 'b-34')!;
    expect(b34.properties.height).toBe(22);
    expect([0, 1, 2]).toContain(b34.properties.tone);
    expect(buildingsGeoJson(pack).features[0]!.properties.tone).toBe(
      fc.features[0]!.properties.tone,
    );
  });

  it('walkways carry whether they are verified (dashed when not)', () => {
    const fc = walkwaysGeoJson(pack);
    expect(fc.features.length).toBe(pack.pathEdges.length);
    expect(fc.features.some((f) => f.properties.verified)).toBe(true);
    expect(fc.features.some((f) => !f.properties.verified)).toBe(true);
  });

  it('trees are small 3D crowns inside the lawns, the same every time', () => {
    const lawns = SAMPLE_LAWNS.map((l) => l.map(sampleToLngLat));
    const a = treesGeoJson(lawns);
    expect(a.features.length).toBeGreaterThan(10);
    expect(a.features[0]!.properties.base).toBeGreaterThan(0);
    expect(treesGeoJson(lawns)).toEqual(a);
  });

  it('a route splits into verified and unverified stretches and ends at the entrance', () => {
    const r = planRoute(buildRoutingGraph(pack), {
      start: { kind: 'point', point: SAMPLE_START },
      destination: { type: 'building', id: 'b-34', entranceId: 'en-34-east' },
      now: new Date('2026-10-19T10:00:00+05:30'),
    });
    if (!r.ok) throw new Error(r.reason);
    const fc = routeGeoJson(pack, r);
    const kinds = new Set(fc.features.map((f) => f.properties.verified));
    expect(kinds).toEqual(new Set([true, false])); // the garden path and east spur are not checked yet
    const last = fc.features.at(-1)!.geometry.coordinates.at(-1);
    expect(last).toEqual(pack.entrances.find((e) => e.id === 'en-34-east')!.point);
  });
});
