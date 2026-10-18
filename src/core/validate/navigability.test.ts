import { describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../../tests/fixtures/campus/fixture-campus';
import type { CampusPack } from '../pack/schema';
import { computeNavigability } from './navigability';

function mutate(change: (pack: CampusPack) => void): CampusPack {
  const pack = fixtureCampus();
  change(pack);
  return pack;
}
const verify = (r: { verificationStatus: string; verifiedAt?: string | undefined }) =>
  Object.assign(r, { verificationStatus: 'field_verified', verifiedAt: '2026-09-01T00:00:00Z' });
const unverify = (r: { verificationStatus: string }) =>
  Object.assign(r, { verificationStatus: 'unverified' });
const edge = (p: CampusPack, id: string) => p.pathEdges.find((e) => e.id === id)!;
const entrance = (p: CampusPack, id: string) => p.entrances.find((e) => e.id === id)!;

describe('computeNavigability (ground-truth rule, spec §6.3)', () => {
  it('fixture: Block 1, the food court and the lab inside Block 1 are fully navigable', () => {
    const nav = computeNavigability(fixtureCampus());
    expect(nav.get('building', 'b-1')).toEqual({ level: 'full', reasons: [] });
    expect(nav.get('place', 'p-food')).toEqual({ level: 'full', reasons: [] });
    expect(nav.get('place', 'p-lab')).toEqual({ level: 'full', reasons: [] });
  });

  it('fixture: Block 2 is approximate, and says why', () => {
    const result = computeNavigability(fixtureCampus()).get('building', 'b-2');
    expect(result.level).toBe('approximate');
    expect(result.reasons).toEqual(
      expect.arrayContaining(['destination_unverified', 'entrance_unverified']),
    );
  });

  it('becomes fully navigable once the building, its entrance and the path are verified', () => {
    const pack = mutate((p) => {
      verify(p.buildings[1]!);
      verify(entrance(p, 'en-b2-main'));
      verify(edge(p, 'e-j2-b2'));
    });
    expect(computeNavigability(pack).get('building', 'b-2')).toEqual({
      level: 'full',
      reasons: [],
    });
  });

  it('one unverified edge on the only route makes it approximate', () => {
    const pack = mutate((p) => {
      verify(p.buildings[1]!);
      verify(entrance(p, 'en-b2-main'));
    });
    expect(computeNavigability(pack).get('building', 'b-2')).toEqual({
      level: 'approximate',
      reasons: ['route_unverified'],
    });
  });

  describe('with one main gate', () => {
    const oneGate = (change: (p: CampusPack) => void = () => {}) =>
      mutate((p) => {
        p.mainGates = ['en-gate1'];
        change(p);
      });

    it('fully navigable when verified from that gate', () => {
      expect(computeNavigability(oneGate()).get('building', 'b-1')).toEqual({
        level: 'full',
        reasons: [],
      });
    });

    it('an unverified path from a gate that is NOT main does not matter', () => {
      const nav = computeNavigability(oneGate((p) => unverify(edge(p, 'e-gate2-j1'))));
      expect(nav.get('building', 'b-1').level).toBe('full');
    });

    it('an unverified gate that is NOT main does not matter', () => {
      const nav = computeNavigability(oneGate((p) => unverify(entrance(p, 'en-gate2'))));
      expect(nav.get('place', 'p-food').level).toBe('full');
    });

    it('an unverified path from the main gate makes it approximate', () => {
      const nav = computeNavigability(oneGate((p) => unverify(edge(p, 'e-gate1-j1'))));
      expect(nav.get('building', 'b-1')).toEqual({
        level: 'approximate',
        reasons: ['route_unverified'],
      });
    });
  });

  it('with two main gates, it must be verified from EVERY main gate, not just one', () => {
    const pack = mutate((p) => unverify(edge(p, 'e-gate2-j1')));
    expect(computeNavigability(pack).get('building', 'b-1')).toEqual({
      level: 'approximate',
      reasons: ['route_unverified'],
    });
  });

  it('an unverified main gate makes everything approximate', () => {
    const nav = computeNavigability(mutate((p) => unverify(entrance(p, 'en-gate2'))));
    expect(nav.get('building', 'b-1').reasons).toContain('gate_unverified');
    expect(nav.get('place', 'p-food').level).toBe('approximate');
  });

  it('a verified edge that is staff-only does not count', () => {
    const pack = mutate((p) => (edge(p, 'e-j1-food').access = 'staff'));
    expect(computeNavigability(pack).get('place', 'p-food').reasons).toContain('route_unverified');
  });

  it('one-way edges only count in their direction', () => {
    const pack = mutate((p) =>
      Object.assign(edge(p, 'e-j2-b1'), { from: 'n-b1', to: 'n-j2', oneWay: true }),
    );
    expect(computeNavigability(pack).get('building', 'b-1').level).toBe('approximate');
  });

  it('a disputed entrance is not verified', () => {
    const pack = mutate((p) => (entrance(p, 'en-b1-main').verificationStatus = 'disputed'));
    expect(computeNavigability(pack).get('building', 'b-1').reasons).toContain(
      'entrance_unverified',
    );
  });

  it('a building with no public entrance says so', () => {
    const pack = mutate((p) =>
      p.entrances.filter((e) => e.buildingId === 'b-1').forEach((e) => (e.access = 'staff')),
    );
    expect(computeNavigability(pack).get('building', 'b-1').reasons).toContain(
      'no_public_entrance',
    );
  });

  it('an unverified place is approximate even in a fully navigable building', () => {
    const pack = mutate((p) => unverify(p.places[1]!));
    expect(computeNavigability(pack).get('place', 'p-lab')).toEqual({
      level: 'approximate',
      reasons: ['destination_unverified'],
    });
  });

  it('a place inside an approximate building is approximate', () => {
    const pack = mutate((p) => (p.places[1]!.buildingId = 'b-2'));
    expect(computeNavigability(pack).get('place', 'p-lab').level).toBe('approximate');
  });

  it('unknown destinations are approximate, never full', () => {
    expect(computeNavigability(fixtureCampus()).get('building', 'nope').level).toBe('approximate');
  });

  it('no main gate: nothing can be fully navigable', () => {
    const nav = computeNavigability(mutate((p) => (p.mainGates = [])));
    expect(nav.get('building', 'b-1').reasons).toContain('no_main_gate');
  });
});
