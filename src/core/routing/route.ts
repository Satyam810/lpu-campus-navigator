/**
 * Walking routes on the phone (spec §10).
 *
 * - A* over public walkways; cost = walking time (1.3 m/s), stairs × 1.5,
 *   covered walkways slightly preferred.
 * - Never uses restricted paths or confirmed closures.
 * - Avoids things closed right now only when their hours are reliable, and
 *   time alone never blocks a route: if hours are the only obstacle, the route
 *   is still returned with a "may be closed" warning (decisions.md).
 * - Destination: the best usable public entrance of a building, an outdoor
 *   place's walkway point, or the walkway point nearest a landmark.
 * - Start: a walkway node, a QR board, or any point projected onto the
 *   nearest walkway (a virtual split of that edge).
 * - Failures say why: off campus, unknown start or destination, no public
 *   entrance, closed, unreachable, already there.
 */
import { distanceM, type LngLat } from '../geo/distance';
import { getHoursStatus, type HoursStatus } from '../hours/hours';
import type { Closure, Entrance, PathEdge } from '../pack/schema';
import { walksThrough } from '../validate/network';
import { closureKey, type RoutingGraph } from './graph';
import { MinHeap } from './heap';

export const WALKING_SPEED_MPS = 1.3;
/** A start point further than this from every walkway counts as off campus. */
export const MAX_SNAP_M = 75;
/** Within this distance of the destination, you are already there. */
export const ARRIVAL_RADIUS_M = 15;

/** Route preference (cost) per edge kind. */
const COST_FACTOR: Partial<Record<PathEdge['kind'], number>> = { stairs: 1.5, covered: 0.95 };
/** Lowest cost factor: keeps the A* heuristic from ever overestimating. */
const MIN_COST_FACTOR = 0.95;
/** Real walking time per edge kind (preference for covered paths is not real time). */
const TIME_FACTOR: Partial<Record<PathEdge['kind'], number>> = { stairs: 1.5 };

export type RouteStart =
  | { kind: 'node'; nodeId: string }
  | { kind: 'qr'; code: string }
  | { kind: 'point'; point: LngLat };

export interface RouteRequest {
  start: RouteStart;
  /** `entranceId`: end at this entrance of the building instead of the best one. */
  destination: { type: 'building' | 'place' | 'landmark'; id: string; entranceId?: string };
  now: Date;
}

export type RouteWarning =
  | { kind: 'may_be_closed'; opensAt?: Date }
  | { kind: 'hours_unverified' }
  | { kind: 'reported_closure'; reason: string }
  | { kind: 'approximate_destination' };

export type RouteFailure =
  | 'off_campus'
  | 'unknown_start'
  | 'unknown_destination'
  | 'no_public_entrance'
  | 'closed'
  | 'unreachable'
  | 'already_there';

export type RouteResult =
  | {
      ok: true;
      distanceM: number;
      durationS: number;
      minutes: number;
      /** Line to draw: start point (if not on a walkway), snap point, then walkway nodes. */
      path: LngLat[];
      nodeIds: string[];
      edgeIds: string[];
      entranceId?: string;
      /** Straight-line distance from the start point to the walkway. */
      startSnapM: number;
      /** "yes" only when every part is verified step-free (spec §6.2). */
      stepFree: 'yes' | 'no' | 'unknown';
      warnings: RouteWarning[];
    }
  | { ok: false; reason: RouteFailure; closureReason?: string; until?: Date };

type RouteFailureResult = Extract<RouteResult, { ok: false }>;

/** Time- and closure-dependent state of one thing (edge, entrance, building, place) right now. */
interface ElementState {
  hardClosure?: Closure;
  /** Closed now according to reliable hours: avoided if possible, never a hard block. */
  closedNow: boolean;
  opensAt?: Date;
  hoursUnverified: boolean;
  reportedClosure?: string;
}

const OPEN: ElementState = { closedNow: false, hoursUnverified: false };

interface Seed {
  node: number;
  costS: number;
  lengthM: number;
  edge?: number;
}

interface Target {
  node: number;
  point: LngLat;
  entrance?: Entrance;
  states: ElementState[];
}

export function planRoute(graph: RoutingGraph, request: RouteRequest): RouteResult {
  const { pack } = graph;
  const now = request.now.getTime();
  const statusCache = new Map<string, HoursStatus>();

  function stateOf(scheduleId: string | undefined, closureKeys: string[]): ElementState {
    const closures = closureKeys.flatMap((k) => graph.closuresByTarget.get(k) ?? []);
    if (scheduleId === undefined && closures.length === 0) return OPEN;
    const active = closures.filter(
      (c) =>
        Date.parse(c.startsAt) <= now && (c.endsAt === undefined || now < Date.parse(c.endsAt)),
    );
    const state: ElementState = { closedNow: false, hoursUnverified: false };
    const hard = active.find((c) => c.reliability === 'confirmed');
    const reported = active.find((c) => c.reliability === 'reported');
    if (hard) state.hardClosure = hard;
    if (reported) state.reportedClosure = reported.reason;
    const schedule = scheduleId === undefined ? undefined : graph.schedules.get(scheduleId);
    if (schedule) {
      let status = statusCache.get(schedule.id);
      if (!status) {
        status = getHoursStatus({
          schedule,
          exceptions: pack.scheduleExceptions,
          closures: [],
          now: request.now,
        });
        statusCache.set(schedule.id, status);
      }
      if (!status.reliable) state.hoursUnverified = true;
      else if (status.state === 'closed') {
        state.closedNow = true;
        if (status.nextChange) state.opensAt = status.nextChange;
      }
    }
    return state;
  }

  // ---- edges that depend on time or closures ----
  const edgeStates = new Map<number, ElementState>();
  for (const i of graph.timedEdges) {
    const e = graph.edges[i] as PathEdge;
    edgeStates.set(i, stateOf(e.scheduleId, [closureKey('edge', e.id)]));
  }
  const hardBlocked = (i: number) => edgeStates.get(i)?.hardClosure !== undefined;

  // ---- destination ----
  const destination = resolveDestination();
  if ('reason' in destination) return destination;
  const { targets, destinationStates, approximate } = destination;

  // ---- start ----
  const start = resolveStart();
  if ('reason' in start) return start;
  const { seeds, startPoint, snapPoint, snapM } = start;

  if (
    seeds.some((s) => s.lengthM === 0 && targets.some((t) => t.node === s.node)) ||
    (startPoint !== undefined &&
      targets.some((t) => distanceM(startPoint, t.point) <= ARRIVAL_RADIUS_M))
  ) {
    return { ok: false, reason: 'already_there' };
  }

  // Pass 1 respects reliable opening hours; pass 2 ignores them (time never blocks on its own).
  const found = search(true) ?? search(false);
  if (!found) return { ok: false, reason: 'unreachable' };
  return buildResult(found);

  // ---------- helpers ----------

  function resolveDestination():
    | { targets: Target[]; destinationStates: ElementState[]; approximate: boolean }
    | RouteFailureResult {
    const { type, id } = request.destination;
    if (type === 'landmark') {
      const landmark = pack.landmarks.find((l) => l.id === id);
      if (!landmark) return { ok: false, reason: 'unknown_destination' };
      const node = nearestNode(landmark.point);
      if (node === undefined) return { ok: false, reason: 'unreachable' };
      return {
        targets: [{ node, point: graph.points[node] as LngLat, states: [] }],
        destinationStates: [],
        approximate: landmark.verificationStatus !== 'field_verified',
      };
    }

    const place = type === 'place' ? pack.places.find((p) => p.id === id) : undefined;
    if (type === 'place' && !place) return { ok: false, reason: 'unknown_destination' };
    const placeState = place ? stateOf(place.scheduleId, [closureKey('place', place.id)]) : OPEN;
    if (placeState.hardClosure) return closedFailure(placeState.hardClosure);
    const approximate = graph.navigability.get(type, id).level === 'approximate';

    if (place && place.buildingId === undefined) {
      const node = place.nodeId === undefined ? undefined : graph.nodeIndex.get(place.nodeId);
      if (node === undefined) return { ok: false, reason: 'unreachable' };
      return {
        targets: [{ node, point: graph.points[node] as LngLat, states: [placeState] }],
        destinationStates: [placeState],
        approximate,
      };
    }

    const buildingId = place?.buildingId ?? id;
    const building = pack.buildings.find((b) => b.id === buildingId);
    if (!building) return { ok: false, reason: 'unknown_destination' };
    const chosen = request.destination.entranceId;
    const ownEntrances = graph.entrancesByBuilding.get(building.id) ?? [];
    if (chosen !== undefined && !ownEntrances.some((e) => e.id === chosen)) {
      return { ok: false, reason: 'unknown_destination' };
    }
    const publicEntrances = ownEntrances.filter(
      (e) => e.access === 'public' && walksThrough(e) && (chosen === undefined || e.id === chosen),
    );
    if (publicEntrances.length === 0) return { ok: false, reason: 'no_public_entrance' };
    const buildingState = stateOf(building.scheduleId, [closureKey('building', building.id)]);
    if (buildingState.hardClosure) return closedFailure(buildingState.hardClosure);

    const targets: Target[] = [];
    let firstClosure: Closure | undefined;
    for (const entrance of publicEntrances) {
      const state = stateOf(entrance.scheduleId, [closureKey('entrance', entrance.id)]);
      const node = graph.nodeIndex.get(entrance.nodeId);
      if (state.hardClosure) firstClosure ??= state.hardClosure;
      else if (node !== undefined) {
        targets.push({ node, point: graph.points[node] as LngLat, entrance, states: [state] });
      }
    }
    if (targets.length === 0) {
      return firstClosure ? closedFailure(firstClosure) : { ok: false, reason: 'unreachable' };
    }
    return { targets, destinationStates: [buildingState, placeState], approximate };
  }

  function closedFailure(c: Closure): RouteFailureResult {
    return {
      ok: false,
      reason: 'closed',
      closureReason: c.reason,
      ...(c.endsAt !== undefined && { until: new Date(c.endsAt) }),
    };
  }

  function resolveStart():
    { seeds: Seed[]; startPoint?: LngLat; snapPoint?: LngLat; snapM: number } | RouteFailureResult {
    const s = request.start;
    if (s.kind !== 'point') {
      const nodeId = s.kind === 'node' ? s.nodeId : graph.qrPoints.get(s.code)?.nodeId;
      const node = nodeId === undefined ? undefined : graph.nodeIndex.get(nodeId);
      if (node === undefined) return { ok: false, reason: 'unknown_start' };
      return { seeds: [{ node, costS: 0, lengthM: 0 }], snapM: 0 };
    }

    const [minLng, minLat, maxLng, maxLat] = pack.campus.bounds;
    const [lng, lat] = s.point;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat)
      return { ok: false, reason: 'off_campus' };

    const snap = nearestEdge(s.point);
    if (!snap || snap.distance > MAX_SNAP_M) return { ok: false, reason: 'off_campus' };
    const e = graph.edges[snap.edge] as PathEdge;
    const seeds: Seed[] = [];
    const toLength = e.lengthM * (1 - snap.t);
    seeds.push({
      node: graph.edgeTo[snap.edge] as number,
      costS: edgeCost(e, toLength),
      lengthM: toLength,
      edge: snap.edge,
    });
    if (!e.oneWay) {
      const fromLength = e.lengthM * snap.t;
      seeds.push({
        node: graph.edgeFrom[snap.edge] as number,
        costS: edgeCost(e, fromLength),
        lengthM: fromLength,
        edge: snap.edge,
      });
    }
    return { seeds, startPoint: s.point, snapPoint: snap.point, snapM: snap.distance };
  }

  function nearestEdge(p: LngLat) {
    // Local flat projection in metres around p (accurate at campus scale).
    const mPerLat = 111_195;
    const mPerLng = 111_195 * Math.cos((p[1] * Math.PI) / 180);
    let best: { edge: number; t: number; distance: number; point: LngLat } | undefined;
    for (let i = 0; i < graph.edges.length; i++) {
      if (hardBlocked(i)) continue;
      const a = graph.points[graph.edgeFrom[i] as number] as LngLat;
      const b = graph.points[graph.edgeTo[i] as number] as LngLat;
      const ax = (a[0] - p[0]) * mPerLng;
      const ay = (a[1] - p[1]) * mPerLat;
      const bx = (b[0] - p[0]) * mPerLng;
      const by = (b[1] - p[1]) * mPerLat;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2));
      const cx = ax + t * dx;
      const cy = ay + t * dy;
      const distance = Math.hypot(cx, cy);
      if (!best || distance < best.distance) {
        best = {
          edge: i,
          t,
          distance,
          point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
        };
      }
    }
    return best;
  }

  function nearestNode(p: LngLat): number | undefined {
    let best: number | undefined;
    let bestDistance = Infinity;
    graph.points.forEach((q, i) => {
      const d = distanceM(p, q);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    });
    return best;
  }

  function search(respectHours: boolean) {
    const n = graph.nodeIds.length;
    const usable = targets.filter((t) => !respectHours || !t.states.some((s) => s.closedNow));
    if (usable.length === 0) return undefined;
    if (respectHours && destinationStates.some((s) => s.closedNow)) return undefined;
    const targetByNode = new Map(usable.map((t) => [t.node, t]));
    const targetPoints = usable.map((t) => t.point);
    const heuristic = (node: number) => {
      const p = graph.points[node] as LngLat;
      let min = Infinity;
      for (const t of targetPoints) min = Math.min(min, distanceM(p, t));
      return (min / WALKING_SPEED_MPS) * MIN_COST_FACTOR;
    };

    const g = new Float64Array(n).fill(Infinity);
    const cameFrom = new Int32Array(n).fill(-1);
    const cameEdge = new Int32Array(n).fill(-1);
    const seedOf = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    const heap = new MinHeap();
    seeds.forEach((seed, i) => {
      if (seed.costS < (g[seed.node] as number)) {
        g[seed.node] = seed.costS;
        seedOf[seed.node] = i;
        heap.push(seed.costS + heuristic(seed.node), seed.node);
      }
    });

    for (let node = heap.pop(); node !== undefined; node = heap.pop()) {
      if (done[node]) continue;
      done[node] = 1;
      const target = targetByNode.get(node);
      if (target) return { target, cameFrom, cameEdge, seedOf, usedHoursOverride: !respectHours };
      const out = graph.outgoing[node] as number[];
      for (let k = 0; k < out.length; k += 2) {
        const next = out[k] as number;
        const edgeIndex = out[k + 1] as number;
        const state = edgeStates.get(edgeIndex);
        if (state?.hardClosure || (respectHours && state?.closedNow)) continue;
        const e = graph.edges[edgeIndex] as PathEdge;
        const cost = (g[node] as number) + edgeCost(e, e.lengthM);
        if (cost < (g[next] as number)) {
          g[next] = cost;
          cameFrom[next] = node;
          cameEdge[next] = edgeIndex;
          seedOf[next] = -1;
          heap.push(cost + heuristic(next), next);
        }
      }
    }
    return undefined;
  }

  function buildResult(found: NonNullable<ReturnType<typeof search>>): RouteResult {
    const { target, cameFrom, cameEdge, seedOf, usedHoursOverride } = found;
    const nodes = [target.node];
    const edges: number[] = [];
    let cur = target.node;
    while ((cameFrom[cur] as number) !== -1) {
      edges.unshift(cameEdge[cur] as number);
      cur = cameFrom[cur] as number;
      nodes.unshift(cur);
    }
    const seed = seeds[seedOf[cur] as number] as Seed;

    let distance = snapM + seed.lengthM;
    let duration = snapM / WALKING_SPEED_MPS + walkTime(seed.edge, seed.lengthM);
    for (const i of edges) {
      const e = graph.edges[i] as PathEdge;
      distance += e.lengthM;
      duration += walkTime(i, e.lengthM);
    }

    const usedEdges = seed.edge === undefined ? edges : [seed.edge, ...edges];
    const states = [
      ...usedEdges.flatMap((i) => edgeStates.get(i) ?? []),
      ...target.states,
      ...destinationStates,
    ];

    const warnings: RouteWarning[] = [];
    const closedNow = states.filter((s) => s.closedNow);
    if (usedHoursOverride && closedNow.length > 0) {
      const opens = closedNow
        .map((s) => s.opensAt?.getTime())
        .filter((t): t is number => t !== undefined);
      warnings.push({
        kind: 'may_be_closed',
        ...(opens.length === closedNow.length && { opensAt: new Date(Math.max(...opens)) }),
      });
    }
    if (states.some((s) => s.hoursUnverified)) warnings.push({ kind: 'hours_unverified' });
    const reported = states.find((s) => s.reportedClosure !== undefined)?.reportedClosure;
    if (reported !== undefined) warnings.push({ kind: 'reported_closure', reason: reported });
    if (approximate) warnings.push({ kind: 'approximate_destination' });

    const edgeObjects = usedEdges.map((i) => graph.edges[i] as PathEdge);
    const parts = [
      ...edgeObjects.map((e) => (e.kind === 'stairs' ? false : e.stepFree)),
      ...(target.entrance ? [target.entrance.stepFree] : []),
    ];
    const stepFree = parts.some((v) => v === false)
      ? 'no'
      : parts.every((v) => v === true)
        ? 'yes'
        : 'unknown';

    const nodePoints = nodes.map((i) => graph.points[i] as LngLat);
    const path = startPoint && snapPoint ? [startPoint, snapPoint, ...nodePoints] : nodePoints;
    return {
      ok: true,
      distanceM: distance,
      durationS: duration,
      minutes: Math.max(1, Math.ceil(duration / 60)),
      path,
      nodeIds: nodes.map((i) => graph.nodeIds[i] as string),
      edgeIds: edges.map((i) => (graph.edges[i] as PathEdge).id),
      ...(target.entrance && { entranceId: target.entrance.id }),
      startSnapM: snapM,
      stepFree,
      warnings,
    };
  }

  function walkTime(edgeIndex: number | undefined, lengthM: number): number {
    const kind = edgeIndex === undefined ? undefined : (graph.edges[edgeIndex] as PathEdge).kind;
    return (lengthM / WALKING_SPEED_MPS) * ((kind && TIME_FACTOR[kind]) ?? 1);
  }
}

function edgeCost(e: PathEdge, lengthM: number): number {
  return (lengthM / WALKING_SPEED_MPS) * (COST_FACTOR[e.kind] ?? 1);
}
