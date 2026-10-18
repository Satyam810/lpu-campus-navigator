export interface GraphEdge {
  from: string;
  to: string;
  oneWay: boolean;
}

/** Directed adjacency: a two-way edge appears in both directions, a one-way edge only forward. */
export type Adjacency = ReadonlyMap<string, readonly string[]>;

export function buildAdjacency(nodeIds: Iterable<string>, edges: Iterable<GraphEdge>): Adjacency {
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  const add = (from: string, to: string) => {
    const list = adj.get(from);
    if (list) list.push(to);
    else adj.set(from, [to]);
  };
  for (const edge of edges) {
    add(edge.from, edge.to);
    if (!edge.oneWay) add(edge.to, edge.from);
  }
  return adj;
}

/** All nodes reachable from `start` following edge directions (including `start`). */
export function reachableFrom(adj: Adjacency, start: string): Set<string> {
  const seen = new Set([start]);
  const stack = [start];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    for (const next of adj.get(node) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

/** Islands of the walkway network, ignoring direction. */
export function connectedComponents(
  nodeIds: Iterable<string>,
  edges: Iterable<GraphEdge>,
): Set<string>[] {
  const undirected = buildAdjacency(
    nodeIds,
    [...edges].map((edge) => ({ ...edge, oneWay: false })),
  );
  const assigned = new Set<string>();
  const components: Set<string>[] = [];
  for (const id of undirected.keys()) {
    if (assigned.has(id)) continue;
    const component = reachableFrom(undirected, id);
    for (const member of component) assigned.add(member);
    components.push(component);
  }
  return components;
}
