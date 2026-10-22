import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { campusPackSchema } from '../../core/pack/schema';
import { convertOsm, type OsmData } from './convert';
import { missingFromOsm, osmToPack, UNNAMED_BUILDING } from './to-pack';

const osm = JSON.parse(readFileSync('tests/fixtures/osm/fixture-osm.json', 'utf8')) as OsmData;
const BOUNDARY: [number, number][] = [
  [0, 0],
  [0.01, 0],
  [0.01, 0.009],
  [0, 0.009],
  [0, 0],
];
const roomFormats = [
  {
    id: 'lpu-block-floor-room',
    template: '{block}-{floor:1}{room:2}',
    description: 'x',
    example: '34-201',
  },
];
const build = (data: OsmData = osm) =>
  osmToPack(convertOsm(data, { boundary: BOUNDARY }), {
    boundary: BOUNDARY,
    fetchedAt: '2026-10-22T00:00:00Z',
    roomFormats,
  });

describe('osmToPack', () => {
  it('makes a valid campus pack, credited to OpenStreetMap', () => {
    const pack = build();
    expect(campusPackSchema.safeParse(pack).success).toBe(true);
    expect(pack.license).toBe('ODbL-1.0');
    expect(pack.attribution).toMatch(/OpenStreetMap contributors/);
  });

  it('marks every item unverified, from OSM, with its OSM id: shown as approximate', () => {
    const pack = build();
    const items = [...pack.buildings, ...pack.entrances, ...pack.places, ...pack.pathEdges];
    expect(items.length).toBeGreaterThan(5);
    for (const r of items) {
      expect(r.verificationStatus).toBe('unverified');
      expect(r.dataSource).toBe('osm');
      expect(r.osmId).toBeTruthy();
    }
  });

  it('never chooses main gates (Satyam picks them on campus)', () => {
    expect(build().mainGates).toEqual([]);
  });

  it('keeps OSM names and block numbers; an unnamed building is marked unnamed, not given a name', () => {
    expect(build().buildings[0]).toMatchObject({ name: 'Fixture OSM Block', blockNo: '9' });
    const noName = structuredClone(osm);
    const way = noName.elements.find((e) => e.type === 'way' && e.id === 104)!;
    delete way.tags!.name;
    delete way.tags!.ref;
    const b = build(noName).buildings[0]!;
    expect(b.name).toBe(UNNAMED_BUILDING);
    expect(b.blockNo).toBeUndefined();
  });

  it('keeps a height only when OSM has one (no drawing defaults as data)', () => {
    expect(build().buildings[0]!.heightM).toBe(10.5);
    const noLevels = structuredClone(osm);
    delete noLevels.elements.find((e) => e.type === 'way' && e.id === 104)!.tags![
      'building:levels'
    ];
    expect(build(noLevels).buildings[0]!.heightM).toBeUndefined();
  });

  it('includes the confirmed LPU room format, and nothing else invented (no hours, no QR boards)', () => {
    const pack = build();
    expect(pack.roomFormats.map((r) => r.template)).toEqual(['{block}-{floor:1}{room:2}']);
    expect(pack.schedules).toEqual([]);
    expect(pack.qrPoints).toEqual([]);
    expect(pack.landmarks).toEqual([]);
  });

  it('lists what OSM does not have, for checking on campus', () => {
    const pack = build();
    const missing = missingFromOsm(pack);
    expect(missing.some((m) => /main gates/i.test(m))).toBe(true);
    expect(missing.some((m) => /opening hours/i.test(m))).toBe(true);
  });
});
