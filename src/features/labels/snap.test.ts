import { describe, expect, it } from 'vitest';
import { distanceM, type LngLat } from '../../core/geo/distance';
import { snapToEdge } from './snap';

// A ~100 m square near LPU.
const ring: LngLat[] = [
  [75.7, 31.25],
  [75.70105, 31.25],
  [75.70105, 31.2509],
  [75.7, 31.2509],
  [75.7, 31.25],
];

describe('snapToEdge', () => {
  it('moves a tap just outside the wall onto the wall', () => {
    const tap: LngLat = [75.7005, 31.24995]; // ~5 m south of the south wall
    const r = snapToEdge(tap, ring)!;
    expect(r.point[1]).toBeCloseTo(31.25, 6);
    expect(r.point[0]).toBeCloseTo(75.7005, 6);
    expect(r.distanceM).toBeLessThan(7);
  });

  it('moves a tap inside the building to the nearest wall', () => {
    const tap: LngLat = [75.70102, 31.2505]; // just inside the east wall
    const r = snapToEdge(tap, ring)!;
    expect(r.point[0]).toBeCloseTo(75.70105, 6);
    expect(distanceM(r.point, tap)).toBeLessThan(5);
  });

  it('ignores taps far from the building (more than 25 m)', () => {
    expect(snapToEdge([75.6995, 31.2495], ring)).toBeNull();
  });
});
