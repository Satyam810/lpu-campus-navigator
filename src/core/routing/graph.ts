/**
 * The walkway graph used for routing, built once per pack and kept in memory
 * (spec §10). Only public edges are included: restricted paths are never used
 * for public routing (spec §6.2).
 */
import type { LngLat } from '../geo/distance';
import type { Closure, CampusPack, Entrance, PathEdge, QrPoint, Schedule } from '../pack/schema';
import { computeNavigability, type NavigabilityIndex } from '../validate/navigability';

export interface RoutingGraph {
  pack: CampusPack;
  nodeIds: string[];
  nodeIndex: Map<string, number>;
  points: LngLat[];
  /** Public edges only. */
  edges: PathEdge[];
  edgeFrom: Int32Array;
  edgeTo: Int32Array;
  /** Outgoing connections per node: [neighbour node, edge index] pairs, flattened. */
  outgoing: number[][];
  /** Edges whose usability depends on time (schedule) or closures. */
  timedEdges: number[];
  entrancesByBuilding: Map<string, Entrance[]>;
  closuresByTarget: Map<string, Closure[]>;
  schedules: Map<string, Schedule>;
  qrPoints: Map<string, QrPoint>;
  navigability: NavigabilityIndex;
}

export const closureKey = (type: Closure['targetType'], id: string) => `${type}:${id}`;

export function buildRoutingGraph(pack: CampusPack): RoutingGraph {
  const nodeIds = pack.pathNodes.map((n) => n.id);
  const nodeIndex = new Map(nodeIds.map((id, i) => [id, i]));
  const points = pack.pathNodes.map((n) => n.point);
  const edges = pack.pathEdges.filter(
    (e) => e.access === 'public' && nodeIndex.has(e.from) && nodeIndex.has(e.to),
  );
  const edgeFrom = new Int32Array(edges.length);
  const edgeTo = new Int32Array(edges.length);
  const outgoing: number[][] = nodeIds.map(() => []);

  const closuresByTarget = new Map<string, Closure[]>();
  for (const c of pack.closures) {
    const key = closureKey(c.targetType, c.targetId);
    closuresByTarget.set(key, [...(closuresByTarget.get(key) ?? []), c]);
  }

  const timedEdges: number[] = [];
  edges.forEach((e, i) => {
    const from = nodeIndex.get(e.from) as number;
    const to = nodeIndex.get(e.to) as number;
    edgeFrom[i] = from;
    edgeTo[i] = to;
    outgoing[from]?.push(to, i);
    if (!e.oneWay) outgoing[to]?.push(from, i);
    if (e.scheduleId !== undefined || closuresByTarget.has(closureKey('edge', e.id))) {
      timedEdges.push(i);
    }
  });

  const entrancesByBuilding = new Map<string, Entrance[]>();
  for (const e of pack.entrances) {
    if (e.buildingId === null) continue;
    entrancesByBuilding.set(e.buildingId, [...(entrancesByBuilding.get(e.buildingId) ?? []), e]);
  }

  return {
    pack,
    nodeIds,
    nodeIndex,
    points,
    edges,
    edgeFrom,
    edgeTo,
    outgoing,
    timedEdges,
    entrancesByBuilding,
    closuresByTarget,
    schedules: new Map(pack.schedules.map((s) => [s.id, s])),
    qrPoints: new Map(pack.qrPoints.map((q) => [q.id, q])),
    navigability: computeNavigability(pack),
  };
}
