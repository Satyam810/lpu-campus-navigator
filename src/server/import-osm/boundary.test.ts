import { describe, expect, it } from 'vitest';
import { boundaryFromOsm, ringArea } from './boundary';
import type { OsmData } from './convert';

// SYNTHETIC TEST DATA, NOT LPU.
const square = (id: number, size: number): OsmData['elements'] => [
  { type: 'node', id: id + 1, lat: 0, lon: 0 },
  { type: 'node', id: id + 2, lat: 0, lon: size },
  { type: 'node', id: id + 3, lat: size, lon: size },
  { type: 'node', id: id + 4, lat: size, lon: 0 },
];

describe('boundaryFromOsm', () => {
  it('reads a closed way', () => {
    const b = boundaryFromOsm({
      elements: [
        ...square(0, 0.01),
        { type: 'way', id: 9, nodes: [1, 2, 3, 4, 1], tags: { name: 'Fixture University' } },
      ],
    });
    expect(b).toMatchObject({
      osmId: 'way/9',
      name: 'Fixture University',
      bbox: [0, 0, 0.01, 0.01],
    });
    expect(b!.areaM2).toBeCloseTo(1_230_000, -5);
  });

  it('joins the outer ways of a multipolygon relation (in any direction)', () => {
    const b = boundaryFromOsm({
      elements: [
        ...square(0, 0.01),
        { type: 'way', id: 20, nodes: [1, 2, 3] },
        { type: 'way', id: 21, nodes: [1, 4, 3] }, // reversed
        {
          type: 'relation',
          id: 30,
          tags: { name: 'Fixture University' },
          members: [
            { type: 'way', ref: 20, role: 'outer' },
            { type: 'way', ref: 21, role: 'outer' },
          ],
        } as never,
      ],
    });
    expect(b?.osmId).toBe('relation/30');
    expect(b?.ring[0]).toEqual(b?.ring.at(-1));
  });

  it('picks the largest candidate', () => {
    const b = boundaryFromOsm({
      elements: [
        ...square(0, 0.01),
        ...square(10, 0.001),
        { type: 'way', id: 1, nodes: [1, 2, 3, 4, 1], tags: { name: 'Big' } },
        { type: 'way', id: 2, nodes: [11, 12, 13, 14, 11], tags: { name: 'Small' } },
      ],
    });
    expect(b?.name).toBe('Big');
  });

  it('returns undefined when nothing closes', () => {
    expect(
      boundaryFromOsm({
        elements: [
          ...square(0, 0.01),
          { type: 'way', id: 1, nodes: [1, 2, 3], tags: { name: 'Open' } },
        ],
      }),
    ).toBeUndefined();
  });

  it('computes area', () => {
    expect(
      ringArea([
        [0, 0],
        [0.001, 0],
        [0.001, 0.001],
        [0, 0.001],
        [0, 0],
      ]),
    ).toBeCloseTo(12_300, -2);
  });
});
