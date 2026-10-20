/**
 * Pack validation (spec §7 data quality, §11 publishing).
 *
 * The same code runs in the admin tools (instant feedback) and in the
 * server-side publish step, which refuses to publish if there is any error.
 * Warnings never block publishing; they feed the data-quality view.
 *
 * Messages are plain English for admins and logs; the UI maps `code` to
 * translated text.
 */
import { distanceM, type LngLat } from '../geo/distance';
import { connectedComponents, reachableFrom } from '../graph/graph';
import { STALE_AFTER_DAYS } from '../hours/hours';
import { matchRoomNumber, parseRoomTemplate } from '../pack/room-format';
import { campusPackSchema, type CampusPack } from '../pack/schema';
import { adjacencyOf, destinationsOf, isVisitorGate, mainGates, walksThrough } from './network';

/** Spec §12: campus pack ≤ 1.5 MB gzipped. */
export const PACK_SIZE_BUDGET_BYTES = 1.5 * 1024 * 1024;
/** Spec §7: points this close together are probably duplicates. */
export const DUPLICATE_DISTANCE_M = 5;
const ENTRANCE_NODE_MAX_M = 15;
/** Allowed rounding between an edge's stored length and the straight line. */
const LENGTH_TOLERANCE_M = 0.5;

export type ErrorCode =
  | 'schema'
  | 'duplicate_id'
  | 'duplicate_qr_code'
  | 'unknown_reference'
  | 'place_without_location'
  | 'self_loop_edge'
  | 'edge_shorter_than_straight_line'
  | 'outside_campus'
  | 'invalid_bounds'
  | 'invalid_footprint'
  | 'building_without_entrance'
  | 'no_main_gate'
  | 'main_gate_not_a_gate'
  | 'main_gate_not_for_visitors'
  | 'disconnected_walkways'
  | 'unreachable_destination'
  | 'invalid_schedule'
  | 'invalid_room_format'
  | 'too_large';

export type WarningCode =
  | 'building_without_public_entrance'
  | 'duplicate_name'
  | 'duplicate_location'
  | 'disputed_item'
  | 'stale_schedule'
  | 'entrance_far_from_node'
  | 'gate_without_name';

export type EntityType =
  | 'building'
  | 'entrance'
  | 'place'
  | 'node'
  | 'edge'
  | 'landmark'
  | 'qr'
  | 'schedule'
  | 'exception'
  | 'closure'
  | 'room_format'
  | 'dictionary';

export interface ValidationIssue<C extends string = ErrorCode | WarningCode> {
  code: C;
  message: string;
  entity?: { type: EntityType; id: string };
}

export interface ValidationReport {
  ok: boolean;
  errors: ValidationIssue<ErrorCode>[];
  warnings: ValidationIssue<WarningCode>[];
  /** The parsed pack, when it passed the schema. */
  pack?: CampusPack;
}

export interface ValidateOptions {
  now?: Date;
  /** Size of the gzipped pack, checked against the budget when given. */
  compressedSizeBytes?: number;
}

export function validatePack(input: unknown, options: ValidateOptions = {}): ValidationReport {
  const parsed = campusPackSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        code: 'schema',
        message: `${issue.path.join('.') || '(root)'}: ${issue.message}`,
      })),
      warnings: [],
    };
  }

  const pack = parsed.data;
  const errors: ValidationIssue<ErrorCode>[] = [];
  const warnings: ValidationIssue<WarningCode>[] = [];
  const error = (code: ErrorCode, message: string, type?: EntityType, id?: string) =>
    errors.push({ code, message, ...(type && id !== undefined && { entity: { type, id } }) });
  const warn = (code: WarningCode, message: string, type?: EntityType, id?: string) =>
    warnings.push({ code, message, ...(type && id !== undefined && { entity: { type, id } }) });

  const ids = checkIds(pack, error);
  checkReferences(pack, ids, error);
  checkGeometry(pack, error, warn);
  checkEntrancesAndGates(pack, error, warn);
  checkNetwork(pack, error);
  checkSchedules(pack, error, warn, options.now ?? new Date());
  checkRoomFormats(pack, error);
  checkQuality(pack, warn);

  if (
    options.compressedSizeBytes !== undefined &&
    options.compressedSizeBytes > PACK_SIZE_BUDGET_BYTES
  ) {
    error(
      'too_large',
      `Pack is ${options.compressedSizeBytes} bytes gzipped; budget is ${PACK_SIZE_BUDGET_BYTES}.`,
    );
  }

  return { ok: errors.length === 0, errors, warnings, pack };
}

type ErrorFn = (code: ErrorCode, message: string, type?: EntityType, id?: string) => void;
type WarnFn = (code: WarningCode, message: string, type?: EntityType, id?: string) => void;

interface IdSets {
  buildings: Set<string>;
  places: Set<string>;
  nodes: Set<string>;
  edges: Set<string>;
  entrances: Set<string>;
  landmarks: Set<string>;
  schedules: Set<string>;
}

function checkIds(pack: CampusPack, error: ErrorFn): IdSets {
  const collect = (
    type: EntityType,
    items: readonly { id: string }[],
    code: ErrorCode = 'duplicate_id',
  ) => {
    const seen = new Set<string>();
    for (const { id } of items) {
      if (seen.has(id)) error(code, `Duplicate ${type} id "${id}".`, type, id);
      seen.add(id);
    }
    return seen;
  };
  const sets: IdSets = {
    buildings: collect('building', pack.buildings),
    places: collect('place', pack.places),
    nodes: collect('node', pack.pathNodes),
    edges: collect('edge', pack.pathEdges),
    entrances: collect('entrance', pack.entrances),
    landmarks: collect('landmark', pack.landmarks),
    schedules: collect('schedule', pack.schedules),
  };
  collect('qr', pack.qrPoints, 'duplicate_qr_code');
  collect('closure', pack.closures);
  collect('room_format', pack.roomFormats);
  return sets;
}

function checkReferences(pack: CampusPack, ids: IdSets, error: ErrorFn) {
  const ref = (ok: boolean, type: EntityType, id: string, what: string) => {
    if (!ok) error('unknown_reference', `${type} "${id}" refers to a missing ${what}.`, type, id);
  };
  const schedule = (type: EntityType, id: string, scheduleId: string | undefined) =>
    ref(
      scheduleId === undefined || ids.schedules.has(scheduleId),
      type,
      id,
      `schedule "${scheduleId}"`,
    );

  for (const b of pack.buildings) schedule('building', b.id, b.scheduleId);
  for (const e of pack.entrances) {
    ref(
      e.buildingId === null || ids.buildings.has(e.buildingId),
      'entrance',
      e.id,
      `building "${e.buildingId}"`,
    );
    ref(ids.nodes.has(e.nodeId), 'entrance', e.id, `node "${e.nodeId}"`);
    schedule('entrance', e.id, e.scheduleId);
  }
  for (const p of pack.places) {
    ref(
      p.buildingId === undefined || ids.buildings.has(p.buildingId),
      'place',
      p.id,
      `building "${p.buildingId}"`,
    );
    ref(p.nodeId === undefined || ids.nodes.has(p.nodeId), 'place', p.id, `node "${p.nodeId}"`);
    schedule('place', p.id, p.scheduleId);
    if (p.buildingId === undefined && p.nodeId === undefined) {
      error(
        'place_without_location',
        `Place "${p.id}" needs a building or a walkway node.`,
        'place',
        p.id,
      );
    }
  }
  for (const e of pack.pathEdges) {
    ref(ids.nodes.has(e.from), 'edge', e.id, `node "${e.from}"`);
    ref(ids.nodes.has(e.to), 'edge', e.id, `node "${e.to}"`);
    schedule('edge', e.id, e.scheduleId);
    if (e.from === e.to)
      error('self_loop_edge', `Edge "${e.id}" starts and ends at the same node.`, 'edge', e.id);
  }
  for (const q of pack.qrPoints) {
    ref(ids.nodes.has(q.nodeId), 'qr', q.id, `node "${q.nodeId}"`);
    ref(
      q.buildingId === undefined || ids.buildings.has(q.buildingId),
      'qr',
      q.id,
      `building "${q.buildingId}"`,
    );
  }
  for (const x of pack.scheduleExceptions) {
    ref(
      ids.schedules.has(x.scheduleId),
      'exception',
      `${x.scheduleId}@${x.dateFrom}`,
      `schedule "${x.scheduleId}"`,
    );
  }
  const closureTargets: Record<string, Set<string>> = {
    building: ids.buildings,
    entrance: ids.entrances,
    edge: ids.edges,
    place: ids.places,
  };
  for (const c of pack.closures) {
    ref(
      closureTargets[c.targetType]?.has(c.targetId) ?? false,
      'closure',
      c.id,
      `${c.targetType} "${c.targetId}"`,
    );
  }
  const dictionaryTargets: Record<string, Set<string> | undefined> = {
    building: ids.buildings,
    place: ids.places,
    landmark: ids.landmarks,
  };
  for (const d of pack.searchDictionary) {
    const targets = dictionaryTargets[d.mapsTo.type];
    // Categories are free labels, not records.
    ref(
      targets === undefined || targets.has(d.mapsTo.id),
      'dictionary',
      d.term,
      `${d.mapsTo.type} "${d.mapsTo.id}"`,
    );
  }
}

function checkGeometry(pack: CampusPack, error: ErrorFn, warn: WarnFn) {
  const [minLng, minLat, maxLng, maxLat] = pack.campus.bounds;
  if (minLng >= maxLng || minLat >= maxLat) {
    error(
      'invalid_bounds',
      'Campus bounds must be [minLng, minLat, maxLng, maxLat] with min < max.',
    );
    return;
  }
  const inside = ([lng, lat]: LngLat) =>
    lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
  const within = (type: EntityType, id: string, points: readonly LngLat[]) => {
    if (!points.every(inside))
      error('outside_campus', `${type} "${id}" is outside the campus boundary.`, type, id);
  };

  for (const b of pack.buildings) {
    within('building', b.id, b.footprint.flat());
    if (b.footprint.some(selfIntersects)) {
      error(
        'invalid_footprint',
        `Building "${b.id}" has a self-intersecting footprint.`,
        'building',
        b.id,
      );
    }
  }
  for (const n of pack.pathNodes) within('node', n.id, [n.point]);
  for (const e of pack.entrances) within('entrance', e.id, [e.point]);
  for (const p of pack.places) within('place', p.id, [p.point]);
  for (const l of pack.landmarks) within('landmark', l.id, [l.point]);
  for (const q of pack.qrPoints) within('qr', q.id, [q.point]);

  const nodePoint = new Map(pack.pathNodes.map((n) => [n.id, n.point]));
  for (const e of pack.pathEdges) {
    const a = nodePoint.get(e.from);
    const b = nodePoint.get(e.to);
    if (!a || !b) continue;
    const straight = distanceM(a, b);
    if (e.lengthM + LENGTH_TOLERANCE_M < straight) {
      error(
        'edge_shorter_than_straight_line',
        `Edge "${e.id}" is ${e.lengthM} m but its ends are ${straight.toFixed(1)} m apart.`,
        'edge',
        e.id,
      );
    }
  }
  for (const e of pack.entrances) {
    const node = nodePoint.get(e.nodeId);
    if (node && distanceM(node, e.point) > ENTRANCE_NODE_MAX_M) {
      warn(
        'entrance_far_from_node',
        `Entrance "${e.id}" is more than ${ENTRANCE_NODE_MAX_M} m from its walkway node.`,
        'entrance',
        e.id,
      );
    }
  }
}

function orientation(p: LngLat, q: LngLat, r: LngLat): number {
  return Math.sign((q[1] - p[1]) * (r[0] - q[0]) - (q[0] - p[0]) * (r[1] - q[1]));
}

function segmentsCross(a: LngLat, b: LngLat, c: LngLat, d: LngLat): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

/** True when two non-adjacent edges of a closed ring cross. */
function selfIntersects(ring: readonly LngLat[]): boolean {
  // Segments of the ring; the last point repeats the first.
  const segments = ring.slice(1).map((end, i) => [ring[i] ?? end, end] as const);
  const n = segments.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // first and last segments share a point
      const [a, b] = segments[i] ?? [];
      const [c, d] = segments[j] ?? [];
      if (a && b && c && d && segmentsCross(a, b, c, d)) return true;
    }
  }
  return false;
}

function checkEntrancesAndGates(pack: CampusPack, error: ErrorFn, warn: WarnFn) {
  for (const b of pack.buildings) {
    const entrances = pack.entrances.filter((e) => e.buildingId === b.id);
    if (entrances.length === 0) {
      error('building_without_entrance', `Building "${b.id}" has no entrance.`, 'building', b.id);
    } else if (!entrances.some((e) => e.access === 'public' && walksThrough(e))) {
      warn(
        'building_without_public_entrance',
        `Building "${b.id}" has no public entrance; it can't be routed to.`,
        'building',
        b.id,
      );
    }
  }
  for (const e of pack.entrances) {
    if (e.kind === 'gate' && e.name === undefined) {
      warn('gate_without_name', `Gate "${e.id}" has no name (e.g. "Gate 1").`, 'entrance', e.id);
    }
  }
  if (pack.mainGates.length === 0)
    error('no_main_gate', 'List at least one main gate in mainGates.');
  const seen = new Set<string>();
  const entrances = new Map(pack.entrances.map((e) => [e.id, e]));
  for (const id of pack.mainGates) {
    if (seen.has(id)) error('duplicate_id', `Main gate "${id}" is listed twice.`, 'entrance', id);
    seen.add(id);
    const gate = entrances.get(id);
    if (!gate) {
      error('unknown_reference', `Main gate "${id}" is not an entrance.`, 'entrance', id);
    } else if (gate.kind !== 'gate') {
      error(
        'main_gate_not_a_gate',
        `Main gate "${id}" must be an entrance of kind "gate".`,
        'entrance',
        id,
      );
    } else if (!isVisitorGate(gate)) {
      error(
        'main_gate_not_for_visitors',
        `Main gate "${id}" must be a gate visitors may walk through (access public, not vehicles-only).`,
        'entrance',
        id,
      );
    }
  }
}

function checkNetwork(pack: CampusPack, error: ErrorFn) {
  const gates = mainGates(pack).filter(isVisitorGate);
  const allowed = new Set(pack.allowedIslands);
  const components = connectedComponents(
    pack.pathNodes.map((n) => n.id),
    pack.pathEdges,
  );
  const mainNode = gates[0]?.nodeId;
  const main =
    components.find((c) => mainNode !== undefined && c.has(mainNode)) ??
    components.reduce<Set<string> | undefined>(
      (big, c) => (!big || c.size > big.size ? c : big),
      undefined,
    );
  for (const component of components) {
    if (component === main || [...component].some((id) => allowed.has(id))) continue;
    const first = [...component].sort()[0] ?? '';
    error(
      'disconnected_walkways',
      `${component.size} walkway node(s) are not connected to the main network (e.g. "${first}"). Connect them or list one in allowedIslands.`,
      'node',
      first,
    );
  }

  // Every advertised destination must be reachable from every main gate over public walkways.
  const publicAdjacency = adjacencyOf(pack, (e) => e.access === 'public');
  const reachable = gates.map((g) => ({
    gate: g.id,
    nodes: reachableFrom(publicAdjacency, g.nodeId),
  }));
  for (const d of destinationsOf(pack)) {
    for (const { gate, nodes } of reachable) {
      if (!d.targetNodes.some((n) => nodes.has(n))) {
        error(
          'unreachable_destination',
          `${d.type} "${d.id}" can't be reached from main gate "${gate}" on public walkways.`,
          d.type,
          d.id,
        );
        break;
      }
    }
  }
}

function checkSchedules(pack: CampusPack, error: ErrorFn, warn: WarnFn, now: Date) {
  for (const s of pack.schedules) {
    for (const [day, intervals] of Object.entries(s.weekly)) {
      for (const [from, to] of intervals ?? []) {
        if (from === to)
          error(
            'invalid_schedule',
            `Schedule "${s.id}" has a zero-length interval on ${day}.`,
            'schedule',
            s.id,
          );
      }
    }
    if (s.verificationStatus === 'field_verified' && s.verifiedAt !== undefined) {
      const ageDays = (now.getTime() - Date.parse(s.verifiedAt)) / 86_400_000;
      if (ageDays > STALE_AFTER_DAYS) {
        warn(
          'stale_schedule',
          `Schedule "${s.id}" was last verified ${Math.floor(ageDays)} days ago.`,
          'schedule',
          s.id,
        );
      }
    }
  }
  for (const x of pack.scheduleExceptions) {
    const id = `${x.scheduleId}@${x.dateFrom}`;
    if (x.dateFrom > x.dateTo)
      error('invalid_schedule', `Exception ${id} ends before it starts.`, 'exception', id);
    if (x.kind === 'special_hours' && (x.hours === undefined || x.hours.length === 0)) {
      error(
        'invalid_schedule',
        `Exception ${id} is "special_hours" but lists no hours.`,
        'exception',
        id,
      );
    }
  }
}

function checkRoomFormats(pack: CampusPack, error: ErrorFn) {
  for (const f of pack.roomFormats) {
    const parsed = parseRoomTemplate(f.template);
    if (!parsed.ok) {
      error('invalid_room_format', `Room format "${f.id}": ${parsed.error}`, 'room_format', f.id);
    } else if (!matchRoomNumber(f.example, parsed.parts)) {
      error(
        'invalid_room_format',
        `Room format "${f.id}" does not match its own example "${f.example}".`,
        'room_format',
        f.id,
      );
    }
  }
}

const normalizeName = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();

function checkQuality(pack: CampusPack, warn: WarnFn) {
  // Duplicate names across everything a user can search for.
  const named: { type: EntityType; id: string; name: string }[] = [
    ...pack.buildings.map((b) => ({ type: 'building' as const, id: b.id, name: b.name })),
    ...pack.places.map((p) => ({ type: 'place' as const, id: p.id, name: p.name })),
    ...pack.landmarks.map((l) => ({ type: 'landmark' as const, id: l.id, name: l.name })),
  ];
  const byName = new Map<string, string>();
  for (const item of named) {
    const key = normalizeName(item.name);
    const other = byName.get(key);
    if (other)
      warn(
        'duplicate_name',
        `${item.type} "${item.id}" has the same name as ${other}.`,
        item.type,
        item.id,
      );
    else byName.set(key, `${item.type} "${item.id}"`);
  }

  // Places and landmarks within 5 m of each other. Grid buckets of ~10 m keep this fast.
  const points: { type: EntityType; id: string; point: LngLat }[] = [
    ...pack.places.map((p) => ({ type: 'place' as const, id: p.id, point: p.point })),
    ...pack.landmarks.map((l) => ({ type: 'landmark' as const, id: l.id, point: l.point })),
  ];
  const CELL = 0.0001;
  const cellKey = (x: number, y: number) => `${x}:${y}`;
  const grid = new Map<string, typeof points>();
  for (const item of points) {
    const x = Math.floor(item.point[0] / CELL);
    const y = Math.floor(item.point[1] / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of grid.get(cellKey(x + dx, y + dy)) ?? []) {
          if (distanceM(item.point, other.point) < DUPLICATE_DISTANCE_M) {
            warn(
              'duplicate_location',
              `${item.type} "${item.id}" is within ${DUPLICATE_DISTANCE_M} m of ${other.type} "${other.id}".`,
              item.type,
              item.id,
            );
          }
        }
      }
    }
    const key = cellKey(x, y);
    grid.set(key, [...(grid.get(key) ?? []), item]);
  }

  // Disputed items need an admin decision (spec §7).
  const records: [EntityType, readonly { id: string; verificationStatus: string }[]][] = [
    ['building', pack.buildings],
    ['entrance', pack.entrances],
    ['place', pack.places],
    ['edge', pack.pathEdges],
    ['landmark', pack.landmarks],
    ['qr', pack.qrPoints],
    ['schedule', pack.schedules],
  ];
  for (const [type, items] of records) {
    for (const item of items) {
      if (item.verificationStatus === 'disputed')
        warn('disputed_item', `${type} "${item.id}" is disputed.`, type, item.id);
    }
  }
}
