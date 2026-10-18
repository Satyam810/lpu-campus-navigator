/**
 * Walkway-network views of a pack, shared by validation and navigability
 * (and later routing).
 */
import { buildAdjacency, type Adjacency } from '../graph/graph';
import type { CampusPack, PathEdge } from '../pack/schema';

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
        .filter((e) => e.buildingId === b.id && e.access === 'public')
        .map((e) => e.nodeId),
    }))
    .filter((d) => d.targetNodes.length > 0);
  const places = pack.places
    .filter((p) => p.buildingId === undefined && p.nodeId !== undefined)
    .map((p) => ({ type: 'place' as const, id: p.id, targetNodes: [p.nodeId as string] }));
  return [...buildings, ...places];
}

export function mainGates(pack: CampusPack) {
  return pack.entrances.filter((e) => e.isMainGate);
}

/** Directed adjacency over the edges that pass `include`. */
export function adjacencyOf(pack: CampusPack, include: (edge: PathEdge) => boolean): Adjacency {
  return buildAdjacency(
    pack.pathNodes.map((n) => n.id),
    pack.pathEdges.filter(include),
  );
}
