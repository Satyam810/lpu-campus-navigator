import { describe, expect, it } from 'vitest';
import { validatePack } from '../../src/core/validate/validate';
import { gridCampus } from '../fixtures/campus/grid-campus';

describe('Fixture Grid Campus (synthetic benchmark data)', () => {
  it('has about 5,000 walkway nodes and passes validation', () => {
    const pack = gridCampus();
    expect(pack.pathNodes.length).toBe(5041);
    const report = validatePack(pack, { now: new Date('2026-10-19T00:00:00Z') });
    expect(report.errors).toEqual([]);
  });
});
