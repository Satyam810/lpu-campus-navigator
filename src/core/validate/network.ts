/**
 * Walkway-network views of a pack, shared by validation and navigability
 * (and later routing).
 */
import { buildAdjacency, type Adjacency } from '../graph/graph';
import type { CampusPack, Entrance, PathEdge } from '../pack/schema';

/** A place someone can be routed to, and the walkway nodes where directions may end. */
export interface Destination {
  type: 'building' | 'place';
  id: string;
  /** Public entrance nodes (buildings) or the place's own node (outdoor places). */
  targetNodes: string[];
}

/**
 * Advertised destinations: buildings with at least one public entrance, and
 * outdoor places with a walkway node. Places inside a building share that
 * building's entrances, so they are covered by the building.
 */
export function destinationsOf(pack: CampusPack): Destination[] {
  const buildings = pack.buildings
    .map((b) => ({
      type: 'building' as const,
      id: b.id,
      targetNodes: pack.entrances
        .filter((e) => e.buildingId === b.id && e.access === 'public' && walksThrough(e))
        .map((e) => e.nodeId),
    }))
    .filter((d) => d.targetNodes.length > 0);
  const places = pack.places
    .filter((p) => p.buildingId === undefined && p.nodeId !== undefined)
    .map((p) => ({ type: 'place' as const, id: p.id, targetNodes: [p.nodeId as string] }));
  return [...buildings, ...places];
}

/** People can walk through it (it is not a vehicles-only entrance). */
export const walksThrough = (e: Entrance) => e.vehicleAccess !== 'only';

/** "Main gate" means a gate visitors may walk through: public and not vehicles-only. */
export const isVisitorGate = (e: Entrance) =>
  e.kind === 'gate' && e.access === 'public' && walksThrough(e);

/** The entrances listed in `pack.mainGates` (unknown ids are skipped; validation reports them). */
export function mainGates(pack: CampusPack) {
  const byId = new Map(pack.entrances.map((e) => [e.id, e]));
  return [...new Set(pack.mainGates)].flatMap((id) => byId.get(id) ?? []);
}

/** Directed adjacency over the edges that pass `include`. */
export function adjacencyOf(pack: CampusPack, include: (edge: PathEdge) => boolean): Adjacency {
  return buildAdjacency(
    pack.pathNodes.map((n) => n.id),
    pack.pathEdges.filter(include),
  );
}
