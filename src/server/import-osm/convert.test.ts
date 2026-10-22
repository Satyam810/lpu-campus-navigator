import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertOsm, type OsmData } from './convert';

const osm = JSON.parse(readFileSync('tests/fixtures/osm/fixture-osm.json', 'utf8')) as OsmData;
const BOUNDARY: [number, number][] = [
  [0, 0],
  [0.01, 0],
  [0.01, 0.009],
  [0, 0.009],
  [0, 0],
];
const result = convertOsm(osm, { boundary: BOUNDARY });
const byId = <T extends { osmId: string }>(items: T[], id: string) =>
  items.find((i) => i.osmId === id);

describe('convertOsm: buildings', () => {
  it('reads a building with its name, OSM ref as block number, and height from levels', () => {
    expect(result.buildings).toEqual([
      expect.objectContaining({
        osmId: 'way/104',
        name: 'Fixture OSM Block',
        blockNo: '9',
        category: 'academic',
        floors: 3,
        heightM: 10.5,
        nameFromOsm: true,
        heightFromOsm: true,
      }),
    ]);
    const ring = result.buildings[0]!.footprint[0]!;
    expect(ring[0]).toEqual(ring.at(-1));
  });

  it('never invents a floor count; uses 2 floors only as a display height', () => {
    const noLevels = structuredClone(osm);
    const way = noLevels.elements.find((e) => e.type === 'way' && e.id === 104)!;
    delete way.tags!['building:levels'];
    const b = convertOsm(noLevels, { boundary: BOUNDARY }).buildings[0]!;
    expect(b.floors).toBeUndefined();
    expect(b.heightM).toBe(7);
    expect(b.heightFromOsm).toBe(false); // a drawing height, not data
  });

  it('marks a placeholder name as not from OSM (never shown as a real name)', () => {
    const noName = structuredClone(osm);
    const way = noName.elements.find((e) => e.type === 'way' && e.id === 104)!;
    delete way.tags!.name;
    delete way.tags!.ref;
    const b = convertOsm(noName, { boundary: BOUNDARY }).buildings[0]!;
    expect(b.nameFromOsm).toBe(false);
    expect(b.blockNo).toBeUndefined();
  });
});

describe('convertOsm: walkway graph', () => {
  it('keeps every walkway point (paths keep their shape) and merges points within 1 m', () => {
    const ids = result.nodes.map((n) => n.osmId).sort();
    expect(ids).toEqual([
      'node/1',
      'node/10',
      'node/13',
      'node/17',
      'node/2',
      'node/3',
      'node/4',
      'node/5',
    ]);
    // node/16 was 0.5 m from node/2: merged, so its footway connects to node/2.
    expect(byId(result.edges, 'way/106#0')).toMatchObject({ from: 'node/2', to: 'node/17' });
  });

  it('maps highway tags to edge kinds and access', () => {
    expect(byId(result.edges, 'way/101#0')).toMatchObject({ kind: 'covered', access: 'public' });
    expect(byId(result.edges, 'way/102#0')).toMatchObject({ kind: 'stairs' });
    expect(byId(result.edges, 'way/105#0')).toMatchObject({ kind: 'road', access: 'restricted' });
    expect(byId(result.edges, 'way/100#1')).toMatchObject({
      from: 'node/2',
      to: 'node/3',
      kind: 'footway',
    });
  });

  it('skips ways closed to people on foot', () => {
    expect(result.edges.some((e) => e.osmId.startsWith('way/107'))).toBe(false);
  });

  it('computes each edge length from its coordinates', () => {
    expect(byId(result.edges, 'way/101#0')!.lengthM).toBeCloseTo(222.4, 0);
  });

  it('does not guess step-free access', () => {
    expect(result.edges.every((e) => e.stepFree === null || e.kind === 'stairs')).toBe(true);
    expect(byId(result.edges, 'way/102#0')!.stepFree).toBe(false);
  });
});

describe('convertOsm: entrances and gates', () => {
  it('reads campus gates and building entrances on walkways', () => {
    expect(result.entrances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          osmId: 'node/1',
          kind: 'gate',
          buildingOsmId: null,
          nodeOsmId: 'node/1',
        }),
        expect.objectContaining({
          osmId: 'node/10',
          kind: 'main',
          buildingOsmId: 'way/104',
          nodeOsmId: 'node/10',
        }),
      ]),
    );
  });
});

describe('convertOsm: places', () => {
  it('links an outdoor place to the nearest walkway point', () => {
    expect(byId(result.places, 'node/11')).toMatchObject({
      name: 'Fixture OSM Cafe',
      category: 'food',
      nodeOsmId: 'node/4',
    });
  });

  it('links a place inside a building to that building', () => {
    expect(byId(result.places, 'node/12')).toMatchObject({
      category: 'washroom',
      buildingOsmId: 'way/104',
    });
  });

  it('skips things outside the campus boundary and reports them', () => {
    expect(byId(result.places, 'node/18')).toBeUndefined();
    expect(result.report.outsideBoundary).toBeGreaterThan(0);
  });
});

describe('convertOsm: report', () => {
  it('counts what it found and what it could not use', () => {
    expect(result.report).toMatchObject({
      buildings: 1,
      walkwayNodes: 8,
      walkwayEdges: 7,
      entrances: 2,
      places: 2,
      mergedNodes: 1,
    });
  });
});
