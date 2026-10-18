import { describe, expect, it } from 'vitest';
import { distanceM } from './distance';

describe('distanceM (haversine)', () => {
  it('is zero for the same point', () => {
    expect(distanceM([75.7, 31.25], [75.7, 31.25])).toBe(0);
  });

  it('matches a known distance: 0.001° of latitude ≈ 111.2 m', () => {
    expect(distanceM([0, 0], [0, 0.001])).toBeCloseTo(111.19, 1);
  });

  it('is symmetric', () => {
    const a: [number, number] = [0.002, 0.003];
    const b: [number, number] = [0.005, 0.001];
    expect(distanceM(a, b)).toBeCloseTo(distanceM(b, a), 9);
  });
});
