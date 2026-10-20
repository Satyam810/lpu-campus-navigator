/**
 * SAMPLE DATA, NOT LPU. A made-up campus for the clickable prototype.
 * It sits near 0°N 0°E (in the sea off West Africa) so it can never be
 * mistaken for real LPU map data (plan non-negotiable 3); the screen says
 * "Sample data" at all times. Block numbers are generic examples.
 *
 * Drawn in metres (x east, y south) and converted to lng/lat. The walkway
 * graph is generated: roads are split where they cross and where each
 * entrance's short spur meets them.
 */
import type { LngLat } from '../../core/geo/distance';
import { distanceM } from '../../core/geo/distance';
import type { Building, CampusPack, Entrance, PathEdge, Place } from '../../core/pack/schema';

type P = [number, number];
const ORIGIN: LngLat = [0.001, 0.006];
const toLngLat = ([x, y]: P): LngLat => [
  Math.round((ORIGIN[0] + x / 111_320) * 1e7) / 1e7,
  Math.round((ORIGIN[1] - y / 110_540) * 1e7) / 1e7,
];

const VERIFIED = {
  verificationStatus: 'field_verified',
  verifiedAt: '2026-10-01T00:00:00Z',
  dataSource: 'volunteer',
  lastUpdatedAt: '2026-10-01T00:00:00Z',
} as const;
const UNVERIFIED = {
  verificationStatus: 'unverified',
  dataSource: 'manual',
  lastUpdatedAt: '2026-10-01T00:00:00Z',
} as const;
const status = (verified: boolean) => (verified ? VERIFIED : UNVERIFIED);

interface RoadDef {
  id: string;
  pts: P[];
  verified: boolean;
  kind?: PathEdge['kind'];
}
/** Walkways and campus roads (people walk on both). */
const ROADS: RoadDef[] = [
  {
    id: 'r-central',
    pts: [
      [0, 236],
      [420, 236],
    ],
    verified: true,
  },
  {
    id: 'r-south',
    pts: [
      [0, 372],
      [420, 372],
    ],
    verified: true,
  },
  {
    id: 'r-spine',
    pts: [
      [136, 0],
      [136, 500],
    ],
    verified: true,
  },
  {
    id: 'r-north',
    pts: [
      [136, 80],
      [420, 80],
    ],
    verified: true,
  },
  {
    id: 'r-garden',
    pts: [
      [284, 80],
      [284, 236],
    ],
    verified: false,
  },
  {
    id: 'r-east',
    pts: [
      [315, 236],
      [315, 372],
    ],
    verified: false,
  },
  {
    id: 'r-hostel',
    pts: [
      [0, 486],
      [420, 486],
    ],
    verified: true,
  },
];

interface EntranceDef {
  id: string;
  at: P;
  kind: Entrance['kind'];
  verified: boolean;
  access?: Entrance['access'];
  name?: string;
}
interface BuildingDef {
  no: string;
  name?: string;
  category: string;
  h: number;
  floors: number;
  pts: P[];
  verified: boolean;
  aliases?: string[];
  entrances: EntranceDef[];
}
const BUILDINGS: BuildingDef[] = [
  {
    no: '34',
    category: 'academic',
    h: 22,
    floors: 6,
    verified: true,
    aliases: ['B34'],
    pts: [
      [150, 120],
      [262, 120],
      [262, 150],
      [212, 150],
      [212, 196],
      [150, 196],
    ],
    entrances: [
      { id: 'en-34-main', at: [180, 196], kind: 'main', verified: true, name: 'Main entrance' },
      { id: 'en-34-east', at: [262, 135], kind: 'side', verified: false, name: 'East entrance' },
      {
        id: 'en-34-staff',
        at: [200, 120],
        kind: 'service',
        verified: true,
        access: 'staff',
        name: 'Staff door',
      },
    ],
  },
  {
    no: '33',
    category: 'academic',
    h: 18,
    floors: 5,
    verified: true,
    pts: [
      [40, 110],
      [112, 110],
      [112, 210],
      [40, 210],
    ],
    entrances: [
      { id: 'en-33-main', at: [112, 160], kind: 'main', verified: true, name: 'Main entrance' },
    ],
  },
  {
    no: '35',
    category: 'academic',
    h: 26,
    floors: 7,
    verified: false,
    pts: [
      [300, 92],
      [372, 92],
      [372, 168],
      [300, 168],
    ],
    entrances: [
      { id: 'en-35-main', at: [300, 130], kind: 'main', verified: false, name: 'Main entrance' },
    ],
  },
  {
    no: '32',
    category: 'academic',
    h: 14,
    floors: 4,
    verified: true,
    pts: [
      [40, 262],
      [128, 262],
      [128, 318],
      [40, 318],
    ],
    entrances: [
      { id: 'en-32-main', at: [84, 262], kind: 'main', verified: true, name: 'Main entrance' },
    ],
  },
  {
    no: '36',
    category: 'academic',
    h: 16,
    floors: 4,
    verified: true,
    pts: [
      [196, 262],
      [300, 262],
      [300, 300],
      [262, 300],
      [262, 338],
      [196, 338],
    ],
    entrances: [
      { id: 'en-36-main', at: [230, 262], kind: 'main', verified: true, name: 'Main entrance' },
      { id: 'en-36-south', at: [230, 338], kind: 'side', verified: false, name: 'South entrance' },
    ],
  },
  {
    no: '37',
    category: 'academic',
    h: 30,
    floors: 8,
    verified: false,
    pts: [
      [330, 250],
      [392, 250],
      [392, 346],
      [330, 346],
    ],
    entrances: [
      { id: 'en-37-main', at: [330, 300], kind: 'main', verified: false, name: 'Main entrance' },
    ],
  },
  {
    no: '31',
    category: 'office',
    h: 12,
    floors: 3,
    verified: true,
    name: 'Block 31, Administration',
    pts: [
      [54, 392],
      [132, 392],
      [132, 444],
      [54, 444],
    ],
    entrances: [
      { id: 'en-31-main', at: [93, 392], kind: 'main', verified: true, name: 'Main entrance' },
    ],
  },
  {
    no: 'BH2',
    category: 'hostel',
    h: 34,
    floors: 10,
    verified: true,
    name: 'Boys Hostel 2',
    aliases: ['BH 2', 'hostel 2'],
    pts: [
      [190, 392],
      [252, 392],
      [252, 470],
      [190, 470],
    ],
    entrances: [
      {
        id: 'en-bh2-main',
        at: [221, 392],
        kind: 'main',
        verified: true,
        access: 'students',
        name: 'Main entrance',
      },
    ],
  },
  {
    no: '38',
    category: 'academic',
    h: 20,
    floors: 5,
    verified: false,
    pts: [
      [300, 400],
      [380, 400],
      [380, 452],
      [300, 452],
    ],
    entrances: [
      { id: 'en-38-main', at: [340, 400], kind: 'main', verified: false, name: 'Main entrance' },
    ],
  },
  {
    no: '30',
    category: 'academic',
    h: 10,
    floors: 3,
    verified: true,
    pts: [
      [150, 20],
      [250, 20],
      [250, 64],
      [150, 64],
    ],
    entrances: [
      { id: 'en-30-main', at: [200, 64], kind: 'main', verified: true, name: 'Main entrance' },
    ],
  },
];
const GATES: EntranceDef[] = [
  { id: 'en-gate-1', at: [0, 236], kind: 'gate', verified: true, name: 'Sample Gate 1' },
  { id: 'en-gate-2', at: [420, 486], kind: 'gate', verified: true, name: 'Sample Gate 2' },
];

/** Lawns and tree spots, for the map only (not part of the pack). */
export const SAMPLE_LAWNS: P[][] = [
  [
    [148, 206],
    [196, 206],
    [196, 230],
    [148, 230],
  ],
  [
    [146, 344],
    [300, 344],
    [300, 366],
    [146, 366],
  ],
  [
    [10, 326],
    [128, 326],
    [128, 366],
    [10, 366],
  ],
  [
    [268, 176],
    [278, 176],
    [278, 228],
    [268, 228],
  ],
  [
    [328, 178],
    [412, 178],
    [412, 230],
    [328, 230],
  ],
  [
    [10, 10],
    [128, 10],
    [128, 72],
    [10, 72],
  ],
  [
    [262, 400],
    [292, 400],
    [292, 478],
    [262, 478],
  ],
];

/** Outdoor places sit on a road at these points (the road is split there). */
const PLACE_STOPS = { food: [222, 372] as P, atm: [150, 236] as P };

/** Where the prototype puts "you" (a fixed sample start, not real GPS). */
export const SAMPLE_START_XY: P = [28, 236];

// ---------- geometry helpers ----------
const key = ([x, y]: P) => `n-${Math.round(x)}-${Math.round(y)}`;
function project(p: P, a: P, b: P): { t: number; q: P; d: number } {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  const q: P = [a[0] + t * dx, a[1] + t * dy];
  return { t, q, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}
function intersect(a: P, b: P, c: P, d: P): P | undefined {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (den === 0) return undefined;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return undefined;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

export function sampleCampus(): CampusPack {
  const nodes = new Map<string, P>();
  const edges: PathEdge[] = [];
  const addNode = (p: P) => {
    const k = key(p);
    if (!nodes.has(k)) nodes.set(k, [Math.round(p[0]), Math.round(p[1])]);
    return k;
  };
  const addEdge = (
    id: string,
    a: P,
    b: P,
    verified: boolean,
    kind: PathEdge['kind'] = 'footway',
  ) => {
    const from = addNode(a),
      to = addNode(b);
    if (from === to) return;
    const lengthM =
      Math.ceil(distanceM(toLngLat(nodes.get(from) ?? a), toLngLat(nodes.get(to) ?? b)) * 10) / 10;
    edges.push({
      id,
      from,
      to,
      kind,
      lengthM,
      oneWay: false,
      stepFree: null,
      access: 'public',
      ...status(verified),
    });
  };

  // Points on each road: ends, crossings with other roads, and entrance spur feet.
  const onRoad = new Map<string, { t: number; p: P }[]>();
  const stopsOn = (road: string, i: number) => {
    const k = `${road}:${i}`;
    let list = onRoad.get(k);
    if (!list) onRoad.set(k, (list = []));
    return list;
  };
  const segs = ROADS.flatMap((r) =>
    r.pts.slice(1).map((b, i) => ({ road: r, i, a: r.pts[i] as P, b })),
  );
  for (const s of segs)
    onRoad.set(`${s.road.id}:${s.i}`, [
      { t: 0, p: s.a },
      { t: 1, p: s.b },
    ]);
  for (const s of segs)
    for (const o of segs) {
      if (s.road === o.road) continue;
      const x = intersect(s.a, s.b, o.a, o.b);
      if (x) stopsOn(s.road.id, s.i).push({ t: project(x, s.a, s.b).t, p: x });
    }
  const spurs: { entrance: EntranceDef; foot: P }[] = [];
  for (const e of [...BUILDINGS.flatMap((b) => b.entrances), ...GATES]) {
    let best: { seg: (typeof segs)[number]; t: number; q: P; d: number } | undefined;
    for (const s of segs) {
      const pr = project(e.at, s.a, s.b);
      if (!best || pr.d < best.d) best = { seg: s, ...pr };
    }
    if (!best) continue;
    stopsOn(best.seg.road.id, best.seg.i).push({ t: best.t, p: best.q });
    spurs.push({ entrance: e, foot: best.q });
  }
  for (const stop of Object.values(PLACE_STOPS))
    for (const s of segs) {
      const pr = project(stop, s.a, s.b);
      if (pr.d < 0.5) stopsOn(s.road.id, s.i).push({ t: pr.t, p: stop });
    }
  for (const s of segs) {
    const pts = stopsOn(s.road.id, s.i)
      .sort((x, y) => x.t - y.t)
      .filter(
        (v, i, all) =>
          i === 0 ||
          Math.hypot(v.p[0] - (all[i - 1]?.p[0] ?? 0), v.p[1] - (all[i - 1]?.p[1] ?? 0)) > 0.5,
      );
    pts.slice(1).forEach((to, i) => {
      const from = pts[i];
      if (from)
        addEdge(`e-${s.road.id}-${s.i}-${i + 1}`, from.p, to.p, s.road.verified, s.road.kind);
    });
  }
  for (const { entrance, foot } of spurs)
    addEdge(`e-spur-${entrance.id}`, foot, entrance.at, entrance.verified);

  const entrance = (e: EntranceDef, buildingId: string | null): Entrance => ({
    id: e.id,
    buildingId,
    ...(e.name !== undefined && { name: e.name }),
    nodeId: key(e.at),
    point: toLngLat(e.at),
    kind: e.kind,
    stepFree: null,
    access: e.access ?? 'public',
    ...(e.kind === 'gate' && { vehicleAccess: 'allowed' as const }),
    ...status(e.verified),
  });

  const buildings: Building[] = BUILDINGS.map((b) => ({
    id: `b-${b.no.toLowerCase()}`,
    name: b.name ?? `Block ${b.no}`,
    blockNo: b.no,
    aliases: b.aliases ?? [],
    category: b.category,
    footprint: [[...b.pts, b.pts[0] as P].map(toLngLat)],
    heightM: b.h,
    floors: b.floors,
    scheduleId: b.category === 'hostel' ? 's-hostel' : 's-blocks',
    ...status(b.verified),
  }));

  const places: Place[] = [
    {
      id: 'p-library',
      name: 'Central Library',
      aliases: ['library', 'books'],
      category: 'library',
      point: toLngLat([76, 160]),
      buildingId: 'b-33',
      floor: 0,
      scheduleId: 's-library',
      indoorNavigable: false,
      ...VERIFIED,
    },
    {
      id: 'p-food',
      name: 'Food Court',
      aliases: ['canteen', 'cafeteria'],
      category: 'food',
      point: toLngLat([222, 355]),
      nodeId: key(PLACE_STOPS.food),
      scheduleId: 's-food',
      indoorNavigable: false,
      ...UNVERIFIED,
    },
    {
      id: 'p-admissions',
      name: 'Admissions Office',
      aliases: ['admission'],
      category: 'admissions',
      point: toLngLat([93, 418]),
      buildingId: 'b-31',
      floor: 1,
      roomFrom: '31-101',
      roomTo: '31-110',
      scheduleId: 's-office',
      indoorNavigable: false,
      ...VERIFIED,
    },
    {
      id: 'p-atm',
      name: 'ATM',
      aliases: [],
      category: 'atm',
      point: toLngLat([150, 240]),
      nodeId: key(PLACE_STOPS.atm),
      indoorNavigable: false,
      ...UNVERIFIED,
    },
  ];

  const daily = (from: string, to: string) =>
    Object.fromEntries(
      ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [[from, to]]]),
    );
  const weekdays = (from: string, to: string) =>
    Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [[from, to]]]));
  const verifiedSchedule = {
    verificationStatus: 'field_verified' as const,
    verifiedAt: '2026-10-01T00:00:00Z',
    dataSource: 'volunteer' as const,
  };

  const pack: CampusPack = {
    schemaVersion: 1,
    version: 1,
    generatedAt: '2026-10-20T00:00:00Z',
    license: 'ODbL-1.0',
    attribution: 'Sample data made for the prototype',
    campus: {
      name: 'Sample Campus (made-up data)',
      bounds: [...toLngLat([-20, 520]), ...toLngLat([440, -20])] as [
        number,
        number,
        number,
        number,
      ],
      timezone: 'Asia/Kolkata',
    },
    buildings,
    entrances: [
      ...BUILDINGS.flatMap((b) => b.entrances.map((e) => entrance(e, `b-${b.no.toLowerCase()}`))),
      ...GATES.map((g) => entrance(g, null)),
    ],
    places,
    pathNodes: [...nodes].map(([id, p]) => ({ id, point: toLngLat(p), level: 0 })),
    pathEdges: edges,
    landmarks: [{ id: 'lm-fountain', name: 'Fountain', point: toLngLat([172, 218]), ...VERIFIED }],
    qrPoints: [],
    schedules: [
      {
        id: 's-blocks',
        name: 'Blocks',
        weekly: weekdays('08:00', '20:00'),
        timezone: 'Asia/Kolkata',
        ...verifiedSchedule,
      },
      {
        id: 's-library',
        name: 'Library',
        weekly: daily('08:00', '22:00'),
        timezone: 'Asia/Kolkata',
        ...verifiedSchedule,
      },
      {
        id: 's-office',
        name: 'Office',
        weekly: weekdays('09:00', '17:00'),
        timezone: 'Asia/Kolkata',
        ...verifiedSchedule,
      },
      {
        id: 's-food',
        name: 'Food court',
        weekly: daily('07:30', '23:00'),
        timezone: 'Asia/Kolkata',
        verificationStatus: 'unverified',
        dataSource: 'manual',
      },
      {
        id: 's-hostel',
        name: 'Hostel',
        weekly: daily('00:00', '24:00'),
        timezone: 'Asia/Kolkata',
        ...verifiedSchedule,
      },
    ],
    scheduleExceptions: [],
    closures: [],
    roomFormats: [
      {
        id: 'rf-block-floor-room',
        template: '{block}-{floor:1}{room:2}',
        description: 'Block-floor+room, e.g. 34-201 = block 34, floor 2',
        example: '34-201',
      },
    ],
    searchDictionary: [],
    mainGates: ['en-gate-1', 'en-gate-2'],
    allowedIslands: [],
  };
  return pack;
}

/** Sample start point as lng/lat. */
export const SAMPLE_START = toLngLat(SAMPLE_START_XY);
/** Metres → lng/lat for map-only shapes (lawns, trees). */
export const sampleToLngLat = toLngLat;
