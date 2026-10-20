import { describe, expect, it } from 'vitest';
import { gridCampus, gridNodeId } from '../../../tests/fixtures/campus/grid-campus';
import type { PathEdge } from '../pack/schema';
import { buildRoutingGraph } from './graph';
import { planRoute, WALKING_SPEED_MPS } from './route';

const pack = gridCampus();
const graph = buildRoutingGraph(pack);
const NOW = new Date('2026-10-19T04:30:00Z');
const SIZE = 71;

/** Deterministic pseudo-random numbers, so failures are reproducible. */
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2 ** 31;
    return s / 2 ** 31;
  };
}

/** Reference: plain Dijkstra over the same costs, written independently of route.ts. */
function referenceSeconds(fromId: string, toId: string): number {
  const time = (e: PathEdge) => (e.lengthM / WALKING_SPEED_MPS) * (e.kind === 'stairs' ? 1.5 : 1);
  const adj = new Map<string, [string, number][]>();
  for (const e of pack.pathEdges) {
    adj.set(e.from, [...(adj.get(e.from) ?? []), [e.to, time(e)]]);
    if (!e.oneWay) adj.set(e.to, [...(adj.get(e.to) ?? []), [e.from, time(e)]]);
  }
  const dist = new Map([[fromId, 0]]);
  const done = new Set<string>();
  for (;;) {
    let best: string | undefined;
    for (const [id, d] of dist)
      if (!done.has(id) && (best === undefined || d < dist.get(best)!)) best = id;
    if (best === undefined) return Infinity;
    if (best === toId) return dist.get(best)!;
    done.add(best);
    for (const [next, t] of adj.get(best) ?? []) {
      const nd = dist.get(best)! + t;
      if (nd < (dist.get(next) ?? Infinity)) dist.set(next, nd);
    }
  }
}

describe('routing on a ~5,000-node campus (spec §10)', () => {
  const rand = random(42);
  const trips = Array.from({ length: 200 }, () => {
    const from = gridNodeId(Math.floor(rand() * SIZE), Math.floor(rand() * SIZE));
    const building = 1 + Math.floor(rand() * 60);
    return { from, building };
  });

  // The reference is deliberately simple (slow, O(n²)); it gets its own generous time limit.
  it('A* finds the same shortest walking time as a reference Dijkstra', { timeout: 60_000 }, () => {
    for (const { from, building } of trips.slice(0, 15)) {
      const r = planRoute(graph, {
        start: { kind: 'node', nodeId: from },
        destination: { type: 'building', id: `b-${building}` },
        now: NOW,
      });
      const entrance = pack.entrances.find((e) => e.buildingId === `b-${building}`)!;
      if (from === entrance.nodeId) continue;
      expect(r.ok, `${from} -> b-${building}`).toBe(true);
      if (r.ok) expect(r.durationS).toBeCloseTo(referenceSeconds(from, entrance.nodeId), 6);
    }
  });

  it('plans a route in under 20 ms (median and 95th percentile)', () => {
    const times: number[] = [];
    for (const { from, building } of trips) {
      const start = performance.now();
      planRoute(graph, {
        start: { kind: 'node', nodeId: from },
        destination: { type: 'building', id: `b-${building}` },
        now: NOW,
      });
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    const p95 = times[Math.floor(times.length * 0.95)]!;
    const max = times.at(-1)!;
    console.info(
      `[routing benchmark] ${pack.pathNodes.length} nodes, ${pack.pathEdges.length} edges, ${times.length} routes: ` +
        `median ${median.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms`,
    );
    expect(median).toBeLessThan(20);
    expect(p95).toBeLessThan(20);
  });

  it('builds the graph quickly (once per pack)', () => {
    const start = performance.now();
    buildRoutingGraph(pack);
    const ms = performance.now() - start;
    console.info(`[routing benchmark] graph build ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });
});
