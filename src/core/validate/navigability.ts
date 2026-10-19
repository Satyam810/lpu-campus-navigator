/**
 * Ground-truth rule (spec §6.3): a destination is advertised as fully
 * navigable only when it, its entrance and every edge on at least one route
 * from EACH main gate are field-verified. Everything else shows
 * "Location approximate — not yet verified".
 *
 * Interpretation (decisions.md): the destination record itself and the main
 * gates must also be verified, and one verified entrance must be reachable
 * from every gate. Stricter is safer: we never over-claim.
 */
import { reachableFrom } from '../graph/graph';
import type { CampusPack } from '../pack/schema';
import { adjacencyOf, isVisitorGate, mainGates, walksThrough } from './network';

export type NavigabilityReason =
  | 'destination_unverified'
  | 'entrance_unverified'
  | 'no_public_entrance'
  | 'gate_unverified'
  | 'no_main_gate'
  | 'route_unverified';

export interface NavigabilityResult {
  level: 'full' | 'approximate';
  /** Empty when full; otherwise why it is approximate (for the data-quality view and badges). */
  reasons: NavigabilityReason[];
}

export interface NavigabilityIndex {
  get(type: 'building' | 'place', id: string): NavigabilityResult;
}

const isVerified = (r: { verificationStatus: string }) => r.verificationStatus === 'field_verified';
const result = (reasons: NavigabilityReason[]): NavigabilityResult => ({
  level: reasons.length === 0 ? 'full' : 'approximate',
  reasons,
});

export function computeNavigability(pack: CampusPack): NavigabilityIndex {
  const gates = mainGates(pack).filter(isVisitorGate);
  const gateReasons: NavigabilityReason[] = [];
  if (gates.length === 0) gateReasons.push('no_main_gate');
  if (gates.some((g) => !isVerified(g))) gateReasons.push('gate_unverified');

  // Nodes reachable from each gate using only verified, public walkways.
  const verifiedAdjacency = adjacencyOf(pack, (e) => e.access === 'public' && isVerified(e));
  const fromEachGate = gates.map((g) => reachableFrom(verifiedAdjacency, g.nodeId));
  const reachableFromAllGates = (node: string) =>
    fromEachGate.length > 0 && fromEachGate.every((set) => set.has(node));

  function routeReasons(targetNodes: string[]): NavigabilityReason[] {
    if (gateReasons.length > 0) return [...gateReasons];
    return targetNodes.some(reachableFromAllGates) ? [] : ['route_unverified'];
  }

  const buildings = new Map<string, NavigabilityResult>();
  for (const b of pack.buildings) {
    const reasons: NavigabilityReason[] = [];
    if (!isVerified(b)) reasons.push('destination_unverified');
    const publicEntrances = pack.entrances.filter(
      (e) => e.buildingId === b.id && e.access === 'public' && walksThrough(e),
    );
    const verifiedEntrances = publicEntrances.filter(isVerified);
    if (publicEntrances.length === 0) reasons.push('no_public_entrance');
    else if (verifiedEntrances.length === 0) reasons.push('entrance_unverified');
    else reasons.push(...routeReasons(verifiedEntrances.map((e) => e.nodeId)));
    buildings.set(b.id, result(reasons));
  }

  const places = new Map<string, NavigabilityResult>();
  for (const p of pack.places) {
    const reasons: NavigabilityReason[] = [];
    if (!isVerified(p)) reasons.push('destination_unverified');
    if (p.buildingId !== undefined) {
      const building = buildings.get(p.buildingId);
      reasons.push(...(building ? building.reasons : ['destination_unverified' as const]));
    } else if (p.nodeId !== undefined) {
      reasons.push(...routeReasons([p.nodeId]));
    } else {
      reasons.push('route_unverified');
    }
    places.set(p.id, result([...new Set(reasons)]));
  }

  const unknown = result(['destination_unverified']);
  return {
    get: (type, id) => (type === 'building' ? buildings.get(id) : places.get(id)) ?? unknown,
  };
}
