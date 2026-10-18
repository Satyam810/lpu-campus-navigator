import { describe, expect, it } from 'vitest';
import { buildAdjacency, connectedComponents, reachableFrom, type GraphEdge } from './graph';

const e = (from: string, to: string, oneWay = false): GraphEdge => ({ from, to, oneWay });

describe('graph helpers', () => {
  it('follows two-way edges in both directions and one-way edges forward only', () => {
    const adj = buildAdjacency(['a', 'b', 'c'], [e('a', 'b'), e('b', 'c', true)]);
    expect(reachableFrom(adj, 'a')).toEqual(new Set(['a', 'b', 'c']));
    expect(reachableFrom(adj, 'c')).toEqual(new Set(['c']));
  });

  it('returns only the start for an unknown node', () => {
    expect(reachableFrom(buildAdjacency([], []), 'x')).toEqual(new Set(['x']));
  });

  it('finds disconnected islands (direction ignored)', () => {
    const comps = connectedComponents(['a', 'b', 'c', 'd'], [e('a', 'b', true), e('c', 'd')]);
    expect(comps.map((c) => [...c].sort())).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('treats an isolated node as its own island', () => {
    expect(connectedComponents(['a'], [])).toEqual([new Set(['a'])]);
  });
});
