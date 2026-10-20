/**
 * SYNTHETIC TEST DATA, NOT LPU: a generated "Fixture Grid Campus" near 0°N 0°E
 * for performance tests (spec §10: route < 20 ms on ~5,000 nodes; §12: search
 * < 50 ms). Every name starts with "Fixture".
 *
 * Walkways form a size × size grid about 11 m apart. Every 7th row edge is
 * stairs, every 11th column edge is one-way, so routing has real choices.
 */
import { distanceM } from '../../../src/core/geo/distance';
import type { CampusPack, PathEdge } from '../../../src/core/pack/schema';

const VERIFIED = {
  verificationStatus: 'field_verified',
  verifiedAt: '2026-09-01T00:00:00Z',
  dataSource: 'volunteer',
  lastUpdatedAt: '2026-09-01T00:00:00Z',
} as const;

const STEP = 0.0001;
const ORIGIN = 0.0005;

export const gridNodeId = (x: number, y: number) => `g-${x}-${y}`;
export const gridPoint = (x: number, y: number): [number, number] => [
  ORIGIN + x * STEP,
  ORIGIN + y * STEP,
];

export interface GridOptions {
  /** Nodes per side (71 → 5,041 nodes). */
  size?: number;
  buildings?: number;
  places?: number;
}

export function gridCampus({
  size = 71,
  buildings = 60,
  places = 300,
}: GridOptions = {}): CampusPack {
  const pathNodes = [];
  const pathEdges: PathEdge[] = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      pathNodes.push({ id: gridNodeId(x, y), point: gridPoint(x, y), level: 0 });
      const link = (id: string, fx: number, fy: number, extra: Partial<PathEdge> = {}) =>
        pathEdges.push({
          id,
          from: gridNodeId(fx, fy),
          to: gridNodeId(x, y),
          kind: 'footway',
          lengthM: Math.ceil(distanceM(gridPoint(fx, fy), gridPoint(x, y)) * 10) / 10,
          oneWay: false,
          stepFree: null,
          access: 'public',
          ...VERIFIED,
          ...extra,
        });
      if (x > 0) link(`ex-${x}-${y}`, x - 1, y, y % 7 === 3 ? { kind: 'stairs' } : {});
      if (y > 0) link(`ey-${x}-${y}`, x, y - 1, x % 11 === 5 ? { oneWay: true } : {});
    }
  }

  // Spread buildings and places over the grid deterministically.
  const spot = (i: number, salt: number) => {
    const n = (i * 7919 + salt * 104729) % (size * size);
    return { x: n % size, y: Math.floor(n / size) };
  };

  const buildingList: CampusPack['buildings'] = [];
  const entrances: CampusPack['entrances'] = [
    {
      id: 'en-grid-gate',
      name: 'Fixture Grid Gate',
      buildingId: null,
      nodeId: gridNodeId(0, 0),
      point: gridPoint(0, 0),
      kind: 'gate',
      stepFree: true,
      access: 'public',
      ...VERIFIED,
    },
  ];
  for (let i = 1; i <= buildings; i++) {
    const { x, y } = spot(i, 1);
    const [lng, lat] = gridPoint(x, y);
    const h = STEP / 3;
    buildingList.push({
      id: `b-${i}`,
      name: `Fixture Hall ${i}`,
      blockNo: String(i),
      aliases: [],
      category: 'academic',
      footprint: [
        [
          [lng + h, lat + h],
          [lng + 2 * h, lat + h],
          [lng + 2 * h, lat + 2 * h],
          [lng + h, lat + 2 * h],
          [lng + h, lat + h],
        ],
      ],
      ...VERIFIED,
    });
    entrances.push({
      id: `en-${i}`,
      buildingId: `b-${i}`,
      nodeId: gridNodeId(x, y),
      point: gridPoint(x, y),
      kind: 'main',
      stepFree: null,
      access: 'public',
      ...VERIFIED,
    });
  }

  const categories = ['food', 'atm', 'washroom', 'library', 'shop', 'sports'];
  const placeList: CampusPack['places'] = [];
  for (let i = 1; i <= places; i++) {
    const { x, y } = spot(i, 2);
    const [lng, lat] = gridPoint(x, y);
    placeList.push({
      id: `p-${i}`,
      name: `Fixture ${categories[i % categories.length]} point ${i}`,
      aliases: [],
      category: categories[i % categories.length] ?? 'shop',
      // Offset slightly from the node so places are not exactly on top of each other.
      point: [lng + STEP * 0.2, lat + STEP * 0.2],
      nodeId: gridNodeId(x, y),
      indoorNavigable: false,
      ...VERIFIED,
    });
  }

  return {
    schemaVersion: 1,
    version: 1,
    generatedAt: '2026-10-19T00:00:00Z',
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    campus: {
      name: 'Fixture Grid Campus (synthetic test data)',
      bounds: [0, 0, 0.01, 0.01],
      timezone: 'Asia/Kolkata',
    },
    buildings: buildingList,
    entrances,
    places: placeList,
    pathNodes,
    pathEdges,
    landmarks: [],
    qrPoints: [],
    schedules: [],
    scheduleExceptions: [],
    closures: [],
    roomFormats: [
      {
        id: 'rf-fixture',
        template: '{block}-{floor:1}{room:2}',
        description: 'Fixture room format',
        example: '34-201',
      },
    ],
    searchDictionary: [],
    mainGates: ['en-grid-gate'],
    allowedIslands: [],
  };
}
