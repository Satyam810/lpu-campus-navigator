import { describe, expect, it } from 'vitest';
import { fixtureCampus, fixtureEdge } from '../../../tests/fixtures/campus/fixture-campus';
import type { CampusPack, Closure } from '../pack/schema';
import { buildRoutingGraph } from './graph';
import { planRoute, WALKING_SPEED_MPS, type RouteRequest } from './route';

/** "2026-10-19 10:00" India time -> Date. 19 Oct 2026 is a Monday. */
const ist = (local: string) => new Date(`${local.replace(' ', 'T')}:00+05:30`);
const MONDAY_10 = ist('2026-10-19 10:00');
const SUNDAY_NOON = ist('2026-10-18 12:00');

function route(
  request: Partial<RouteRequest> & Pick<RouteRequest, 'destination'>,
  change: (p: CampusPack) => void = () => {},
) {
  const pack = fixtureCampus();
  change(pack);
  return planRoute(buildRoutingGraph(pack), {
    start: { kind: 'node', nodeId: 'n-gate1' },
    now: MONDAY_10,
    ...request,
  });
}

const toBlock1 = { destination: { type: 'building', id: 'b-1' } } as const;
const edge = (p: CampusPack, id: string) => p.pathEdges.find((e) => e.id === id)!;
const closure = (patch: Partial<Closure>): Closure => ({
  id: 'c-1',
  targetType: 'edge',
  targetId: 'e-food-j2',
  startsAt: '2026-10-01T00:00:00Z',
  reason: 'Fixture works',
  reliability: 'confirmed',
  ...patch,
});

describe('planRoute: happy paths', () => {
  it('walks from gate 1 to the Block 1 main entrance', () => {
    const r = route(toBlock1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.nodeIds).toEqual(['n-gate1', 'n-j1', 'n-food', 'n-j2', 'n-b1']);
    expect(r.entranceId).toBe('en-b1-main');
    expect(r.distanceM).toBeCloseTo(1047, -1);
    expect(r.durationS).toBeCloseTo(r.distanceM / WALKING_SPEED_MPS, 0);
    expect(r.minutes).toBe(Math.ceil(r.durationS / 60));
    expect(r.path[0]).toEqual([0.001, 0.001]);
    expect(r.path.at(-1)).toEqual([0.004, 0.006]);
    expect(r.warnings).toEqual([]);
  });

  it('starts exactly at a QR board', () => {
    const r = route({ ...toBlock1, start: { kind: 'qr', code: 'FX01' } });
    expect(r.ok && r.nodeIds[0]).toBe('n-gate1');
  });

  it('starts from a GPS or tapped point in the middle of a walkway', () => {
    const r = route({ ...toBlock1, start: { kind: 'point', point: [0.003, 0.0011] } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.path[0]).toEqual([0.003, 0.0011]);
    expect(r.startSnapM).toBeCloseTo(11.1, 0);
    expect(r.nodeIds[0]).toBe('n-j1');
    expect(r.distanceM).toBeLessThan(1047 - 200);
  });

  it('routes to an outdoor place (ends at its walkway point)', () => {
    const r = route({ destination: { type: 'place', id: 'p-food' } });
    expect(r.ok && r.nodeIds.at(-1)).toBe('n-food');
  });

  it('routes to a place inside a building via the building entrance', () => {
    const r = route({ destination: { type: 'place', id: 'p-lab' } });
    expect(r.ok && r.entranceId).toBe('en-b1-main');
  });

  it('routes to a landmark (ends at the nearest walkway point)', () => {
    const r = route({ destination: { type: 'landmark', id: 'lm-fountain' } });
    expect(r.ok && r.nodeIds.at(-1)).toBe('n-j2');
  });

  it('marks an unverified destination as approximate, and still routes', () => {
    const r = route({ destination: { type: 'building', id: 'b-2' } });
    expect(r.ok).toBe(true);
    expect(r.ok && r.warnings).toContainEqual({ kind: 'approximate_destination' });
    expect(r.ok && r.entranceId).toBe('en-b2-main'); // never the staff-only side door
  });
});

describe('planRoute: a chosen entrance (place card "fingerpost" blades)', () => {
  it('ends at the entrance the visitor picked', () => {
    const r = route({ destination: { type: 'building', id: 'b-2', entranceId: 'en-b2-main' } });
    expect(r.ok && r.entranceId).toBe('en-b2-main');
  });

  it('refuses an entrance visitors may not use (staff only)', () => {
    const r = route({ destination: { type: 'building', id: 'b-2', entranceId: 'en-b2-side' } });
    expect(r).toMatchObject({ ok: false, reason: 'no_public_entrance' });
  });

  it("refuses an entrance that is not this building's", () => {
    const r = route({ destination: { type: 'building', id: 'b-2', entranceId: 'en-b1-main' } });
    expect(r).toMatchObject({ ok: false, reason: 'unknown_destination' });
  });
});

describe('planRoute: vehicle-only entrances', () => {
  it('never ends a walking route at an entrance only vehicles may use', () => {
    const r = route({ destination: { type: 'building', id: 'b-1' } }, (p) => {
      p.entrances.find((e) => e.id === 'en-b1-main')!.vehicleAccess = 'only';
    });
    expect(r).toEqual({ ok: false, reason: 'no_public_entrance' });
  });
});

describe('planRoute: failure reasons (spec §10: explain, never a generic error)', () => {
  it('off campus: outside the campus area', () => {
    expect(route({ ...toBlock1, start: { kind: 'point', point: [0.5, 0.5] } })).toEqual({
      ok: false,
      reason: 'off_campus',
    });
  });

  it('off campus: inside the boundary but far from every walkway', () => {
    expect(route({ ...toBlock1, start: { kind: 'point', point: [0.0095, 0.0095] } })).toEqual({
      ok: false,
      reason: 'off_campus',
    });
  });

  it('unknown QR code', () => {
    expect(route({ ...toBlock1, start: { kind: 'qr', code: 'NOPE1' } })).toEqual({
      ok: false,
      reason: 'unknown_start',
    });
  });

  it('unknown destination', () => {
    expect(route({ destination: { type: 'building', id: 'b-404' } })).toEqual({
      ok: false,
      reason: 'unknown_destination',
    });
  });

  it('no public entrance', () => {
    const r = route({ destination: { type: 'building', id: 'b-2' } }, (p) =>
      p.entrances.filter((e) => e.buildingId === 'b-2').forEach((e) => (e.access = 'staff')),
    );
    expect(r).toEqual({ ok: false, reason: 'no_public_entrance' });
  });

  it('unreachable: the only path is staff-only', () => {
    const r = route(toBlock1, (p) => (edge(p, 'e-j1-food').access = 'staff'));
    expect(r).toEqual({ ok: false, reason: 'unreachable' });
  });

  it('unreachable: a one-way path points the wrong way', () => {
    const r = route(toBlock1, (p) =>
      Object.assign(edge(p, 'e-j2-b1'), { from: 'n-b1', to: 'n-j2', oneWay: true }),
    );
    expect(r).toEqual({ ok: false, reason: 'unreachable' });
  });

  it('closed: a confirmed closure of the building, with its reason and end time', () => {
    const r = route(toBlock1, (p) =>
      p.closures.push(
        closure({ targetType: 'building', targetId: 'b-1', endsAt: '2026-10-25T00:00:00+05:30' }),
      ),
    );
    expect(r).toEqual({
      ok: false,
      reason: 'closed',
      closureReason: 'Fixture works',
      until: new Date('2026-10-25T00:00:00+05:30'),
    });
  });

  it('closed: a confirmed closure of the place', () => {
    const r = route({ destination: { type: 'place', id: 'p-food' } }, (p) =>
      p.closures.push(closure({ targetType: 'place', targetId: 'p-food' })),
    );
    expect(r).toMatchObject({ ok: false, reason: 'closed' });
  });

  it('already there', () => {
    expect(route({ ...toBlock1, start: { kind: 'node', nodeId: 'n-b1' } })).toEqual({
      ok: false,
      reason: 'already_there',
    });
  });
});

describe('planRoute: closures and opening hours (spec §10)', () => {
  it('a confirmed closure on the only path makes it unreachable', () => {
    expect(route(toBlock1, (p) => p.closures.push(closure({}))).ok).toBe(false);
  });

  it('closures that have ended are ignored', () => {
    const r = route(toBlock1, (p) => p.closures.push(closure({ endsAt: '2026-10-02T00:00:00Z' })));
    expect(r.ok).toBe(true);
  });

  it('a reported (unconfirmed) closure only warns', () => {
    const r = route(toBlock1, (p) => p.closures.push(closure({ reliability: 'reported' })));
    expect(r.ok && r.warnings).toContainEqual({
      kind: 'reported_closure',
      reason: 'Fixture works',
    });
  });

  it('time alone never blocks a route: closed building (verified hours) -> route + "may be closed"', () => {
    const r = route({ ...toBlock1, now: SUNDAY_NOON });
    expect(r.ok).toBe(true);
    expect(r.ok && r.warnings).toContainEqual({
      kind: 'may_be_closed',
      opensAt: ist('2026-10-19 09:00'),
    });
  });

  it('unverified hours never block and never claim "closed": they warn "hours unverified"', () => {
    // Food court hours (08:00–22:00) are unverified; at 23:00 we still route, without "may be closed".
    const r = route({ destination: { type: 'place', id: 'p-food' }, now: ist('2026-10-19 23:00') });
    expect(r.ok && r.warnings).toEqual([{ kind: 'hours_unverified' }]);
  });

  it('avoids a path that is closed now (verified hours) when another path exists', () => {
    const withShortcut = (p: CampusPack) => {
      p.pathEdges.push({
        ...fixtureEdge('e-shortcut', 'n-j1', 'n-j2', true, { kind: 'covered' }),
        scheduleId: 's-weekday',
      });
    };
    const monday = route({ ...toBlock1 }, withShortcut);
    expect(monday.ok && monday.edgeIds).toContain('e-shortcut');

    const sunday = route({ ...toBlock1, now: SUNDAY_NOON }, (p) => {
      withShortcut(p);
      delete p.buildings[0]!.scheduleId;
    });
    expect(sunday.ok && sunday.edgeIds).not.toContain('e-shortcut');
    expect(sunday.ok && sunday.warnings).toEqual([]);
  });
});

describe('planRoute: costs', () => {
  it('prefers a covered walkway over an open one of the same length', () => {
    const r = route(toBlock1, (p) =>
      p.pathEdges.push(fixtureEdge('e-open-twin', 'n-food', 'n-j2', true)),
    );
    expect(r.ok && r.edgeIds).toContain('e-food-j2'); // the covered one
  });

  it('avoids stairs when a flat path of the same length exists, and counts stairs as slower', () => {
    const r = route(toBlock1, (p) =>
      p.pathEdges.push(fixtureEdge('e-stairs-twin', 'n-j1', 'n-food', true, { kind: 'stairs' })),
    );
    expect(r.ok && r.edgeIds).toContain('e-j1-food');

    const stairsOnly = route(toBlock1, (p) => (edge(p, 'e-j1-food').kind = 'stairs'));
    const flat = route(toBlock1);
    expect(stairsOnly.ok && flat.ok && stairsOnly.durationS > flat.durationS).toBe(true);
  });
});

describe('planRoute: step-free is never over-claimed (spec §6.2)', () => {
  it('unknown by default', () => {
    expect(route(toBlock1)).toMatchObject({ ok: true, stepFree: 'unknown' });
  });

  it('yes only when every edge and the entrance are verified step-free', () => {
    const r = route(toBlock1, (p) => {
      p.pathEdges.forEach((e) => (e.stepFree = true));
      p.entrances.forEach((e) => (e.stepFree = true));
    });
    expect(r).toMatchObject({ ok: true, stepFree: 'yes' });
  });

  it('no as soon as one part has stairs or is known not step-free', () => {
    const r = route(toBlock1, (p) => {
      p.pathEdges.forEach((e) => (e.stepFree = true));
      p.entrances.forEach((e) => (e.stepFree = true));
      edge(p, 'e-j2-b1').kind = 'stairs';
    });
    expect(r).toMatchObject({ ok: true, stepFree: 'no' });
  });
});
