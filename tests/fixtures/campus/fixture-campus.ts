/**
 * SYNTHETIC TEST DATA, NOT LPU.
 * "Fixture Campus" sits near 0°N 0°E (in the Gulf of Guinea) so it can never be
 * mistaken for real LPU map data (plan non-negotiable 3). Every name starts
 * with "Fixture".
 *
 * Layout (not to scale), ✓ = field_verified edge:
 *
 *            [Block 1]        [Block 2]
 *              n-b1           n-b2 (unverified) - n-b2side (staff only)
 *                 \ ✓        / (unverified)
 *                   n-j2 (fountain)
 *                    | ✓ (covered)
 *                  n-food (Food Court)
 *                    | ✓
 *  n-gate1 ✓ ---- n-j1 ---- ✓ n-gate2
 */
import { distanceM, type LngLat } from '../../../src/core/geo/distance';
import type { CampusPack, PathEdge } from '../../../src/core/pack/schema';

const VERIFIED = {
  verificationStatus: 'field_verified',
  verifiedAt: '2026-09-01T00:00:00Z',
  dataSource: 'volunteer',
  lastUpdatedAt: '2026-09-01T00:00:00Z',
} as const;
const UNVERIFIED = {
  verificationStatus: 'unverified',
  dataSource: 'osm',
  lastUpdatedAt: '2026-08-01T00:00:00Z',
} as const;

export const FIXTURE_NODES: Record<string, LngLat> = {
  'n-gate1': [0.001, 0.001],
  'n-gate2': [0.009, 0.001],
  'n-j1': [0.005, 0.001],
  'n-food': [0.005, 0.003],
  'n-j2': [0.005, 0.005],
  'n-b1': [0.004, 0.006],
  'n-b2': [0.006, 0.006],
  'n-b2side': [0.0066, 0.0062],
};

function node(id: string): LngLat {
  const point = FIXTURE_NODES[id];
  if (!point) throw new Error(`fixture: unknown node ${id}`);
  return point;
}

/** Builds an edge whose length is the straight-line distance rounded up to 0.1 m. */
export function fixtureEdge(
  id: string,
  from: string,
  to: string,
  verified: boolean,
  extra: Partial<PathEdge> = {},
): PathEdge {
  return {
    id,
    from,
    to,
    kind: 'footway',
    lengthM: Math.ceil(distanceM(node(from), node(to)) * 10) / 10,
    oneWay: false,
    stepFree: null,
    access: 'public',
    ...(verified ? VERIFIED : UNVERIFIED),
    ...extra,
  };
}

const square = (lng: number, lat: number, half = 0.0005): LngLat[][] => [
  [
    [lng - half, lat - half],
    [lng + half, lat - half],
    [lng + half, lat + half],
    [lng - half, lat + half],
    [lng - half, lat - half],
  ],
];

const EVERY_DAY = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const daily = (from: string, to: string) =>
  Object.fromEntries(EVERY_DAY.map((d) => [d, [[from, to]]])) as Record<
    (typeof EVERY_DAY)[number],
    [string, string][]
  >;

/** Returns a fresh, valid fixture pack. Tests may mutate the result freely. */
export function fixtureCampus(): CampusPack {
  const pack: CampusPack = {
    schemaVersion: 1,
    version: 1,
    generatedAt: '2026-10-18T00:00:00Z',
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    campus: {
      name: 'Fixture Campus (synthetic test data)',
      bounds: [0, 0, 0.01, 0.01],
      timezone: 'Asia/Kolkata',
    },
    buildings: [
      {
        id: 'b-1',
        name: 'Fixture Block 1',
        blockNo: '1',
        aliases: ['FB1'],
        category: 'academic',
        footprint: square(0.004, 0.0067),
        heightM: 14,
        floors: 4,
        scheduleId: 's-weekday',
        ...VERIFIED,
      },
      {
        id: 'b-2',
        name: 'Fixture Block 2',
        blockNo: '2',
        aliases: [],
        category: 'academic',
        footprint: square(0.006, 0.0067),
        ...UNVERIFIED,
      },
    ],
    entrances: [
      {
        id: 'en-gate1',
        name: 'Fixture Gate 1',
        vehicleAccess: 'allowed',
        buildingId: null,
        nodeId: 'n-gate1',
        point: node('n-gate1'),
        kind: 'gate',
        stepFree: true,
        access: 'public',
        scheduleId: 's-gate',
        ...VERIFIED,
      },
      {
        id: 'en-gate2',
        name: 'Fixture Gate 2',
        buildingId: null,
        nodeId: 'n-gate2',
        point: node('n-gate2'),
        kind: 'gate',
        stepFree: null,
        access: 'public',
        ...VERIFIED,
      },
      {
        id: 'en-b1-main',
        buildingId: 'b-1',
        nodeId: 'n-b1',
        point: node('n-b1'),
        kind: 'main',
        stepFree: null,
        access: 'public',
        ...VERIFIED,
      },
      {
        id: 'en-b2-main',
        buildingId: 'b-2',
        nodeId: 'n-b2',
        point: node('n-b2'),
        kind: 'main',
        stepFree: null,
        access: 'public',
        ...UNVERIFIED,
      },
      {
        id: 'en-b2-side',
        buildingId: 'b-2',
        nodeId: 'n-b2side',
        point: node('n-b2side'),
        kind: 'side',
        stepFree: null,
        access: 'staff',
        ...UNVERIFIED,
      },
    ],
    places: [
      {
        id: 'p-food',
        name: 'Fixture Food Court',
        aliases: [],
        category: 'food',
        point: [0.0051, 0.003],
        nodeId: 'n-food',
        scheduleId: 's-food',
        indoorNavigable: false,
        ...VERIFIED,
      },
      {
        id: 'p-lab',
        name: 'Fixture Lab',
        aliases: [],
        category: 'lab',
        point: [0.004, 0.0067],
        buildingId: 'b-1',
        floor: 2,
        roomFrom: '1-201',
        roomTo: '1-201',
        indoorNavigable: false,
        ...VERIFIED,
      },
    ],
    pathNodes: Object.entries(FIXTURE_NODES).map(([id, point]) => ({ id, point, level: 0 })),
    pathEdges: [
      fixtureEdge('e-gate1-j1', 'n-gate1', 'n-j1', true),
      fixtureEdge('e-gate2-j1', 'n-gate2', 'n-j1', true),
      fixtureEdge('e-j1-food', 'n-j1', 'n-food', true),
      fixtureEdge('e-food-j2', 'n-food', 'n-j2', true, { kind: 'covered' }),
      fixtureEdge('e-j2-b1', 'n-j2', 'n-b1', true),
      fixtureEdge('e-j2-b2', 'n-j2', 'n-b2', false),
      fixtureEdge('e-b2-b2side', 'n-b2', 'n-b2side', false, { access: 'staff' }),
    ],
    landmarks: [
      { id: 'lm-fountain', name: 'Fixture Fountain', point: [0.0051, 0.005], ...VERIFIED },
    ],
    qrPoints: [
      {
        id: 'FX01',
        label: 'Fixture Gate 1 board',
        point: node('n-gate1'),
        headingDeg: 0,
        nodeId: 'n-gate1',
        ...VERIFIED,
      },
    ],
    schedules: [
      {
        id: 's-weekday',
        name: 'Fixture office hours',
        weekly: {
          mon: [['09:00', '17:00']],
          tue: [['09:00', '17:00']],
          wed: [['09:00', '17:00']],
          thu: [['09:00', '17:00']],
          fri: [['09:00', '17:00']],
          sat: [['09:00', '13:00']],
        },
        timezone: 'Asia/Kolkata',
        verificationStatus: 'field_verified',
        verifiedAt: '2026-09-01T00:00:00Z',
        dataSource: 'volunteer',
      },
      {
        id: 's-food',
        name: 'Fixture food court hours',
        weekly: daily('08:00', '22:00'),
        timezone: 'Asia/Kolkata',
        verificationStatus: 'unverified',
        dataSource: 'osm',
      },
      {
        id: 's-gate',
        name: 'Fixture gate hours',
        weekly: daily('06:00', '22:00'),
        timezone: 'Asia/Kolkata',
        verificationStatus: 'field_verified',
        verifiedAt: '2026-09-01T00:00:00Z',
        dataSource: 'university',
      },
    ],
    scheduleExceptions: [
      {
        scheduleId: 's-weekday',
        dateFrom: '2026-11-02',
        dateTo: '2026-11-02',
        kind: 'closed',
        reason: 'Fixture holiday',
      },
    ],
    closures: [],
    roomFormats: [
      {
        id: 'rf-block-floor-room',
        template: '{block}-{floor:1}{room:2}',
        description: 'Block-floor+room, e.g. 34-201 = block 34, floor 2 (assumption, to verify)',
        example: '34-201',
      },
    ],
    searchDictionary: [
      {
        term: 'fixture canteen',
        mapsTo: { type: 'place', id: 'p-food' },
        kind: 'nickname',
        verificationStatus: 'unverified',
      },
    ],
    mainGates: ['en-gate1', 'en-gate2'],
    allowedIslands: [],
  };
  return structuredClone(pack);
}
