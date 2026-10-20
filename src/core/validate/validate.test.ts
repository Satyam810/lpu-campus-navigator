import { describe, expect, it } from 'vitest';
import { fixtureCampus, fixtureEdge } from '../../../tests/fixtures/campus/fixture-campus';
import type { CampusPack } from '../pack/schema';
import { PACK_SIZE_BUDGET_BYTES, validatePack, type ValidationReport } from './validate';

const NOW = new Date('2026-10-18T12:00:00Z');
const run = (pack: unknown, options = {}) => validatePack(pack, { now: NOW, ...options });
const errorCodes = (r: ValidationReport) => r.errors.map((e) => e.code);
const warningCodes = (r: ValidationReport) => r.warnings.map((w) => w.code);

function mutate(change: (pack: CampusPack) => void): CampusPack {
  const pack = fixtureCampus();
  change(pack);
  return pack;
}

describe('validatePack: the fixture', () => {
  it('passes with no errors and no warnings', () => {
    const report = run(fixtureCampus());
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
  });
});

describe('validatePack: errors (block publishing, spec §11)', () => {
  it('schema problems are reported with the field path, and stop further checks', () => {
    const report = run({ ...fixtureCampus(), buildings: 'nope' });
    expect(report.ok).toBe(false);
    expect(errorCodes(report)).toEqual(['schema']);
    expect(report.errors[0]!.message).toContain('buildings');
  });

  it('duplicate ids', () => {
    const report = run(mutate((p) => p.buildings.push({ ...p.buildings[0]! })));
    expect(errorCodes(report)).toContain('duplicate_id');
    expect(report.errors.find((e) => e.code === 'duplicate_id')?.entity).toEqual({
      type: 'building',
      id: 'b-1',
    });
  });

  it('duplicate QR codes', () => {
    const report = run(
      mutate((p) => p.qrPoints.push({ ...p.qrPoints[0]!, label: 'Fixture copy' })),
    );
    expect(errorCodes(report)).toContain('duplicate_qr_code');
  });

  it.each([
    ['entrance -> building', (p: CampusPack) => (p.entrances[2]!.buildingId = 'b-missing')],
    ['entrance -> node', (p: CampusPack) => (p.entrances[2]!.nodeId = 'n-missing')],
    ['edge -> node', (p: CampusPack) => (p.pathEdges[0]!.to = 'n-missing')],
    ['place -> building', (p: CampusPack) => (p.places[1]!.buildingId = 'b-missing')],
    ['place -> node', (p: CampusPack) => (p.places[0]!.nodeId = 'n-missing')],
    ['QR -> node', (p: CampusPack) => (p.qrPoints[0]!.nodeId = 'n-missing')],
    ['building -> schedule', (p: CampusPack) => (p.buildings[0]!.scheduleId = 's-missing')],
    [
      'exception -> schedule',
      (p: CampusPack) => (p.scheduleExceptions[0]!.scheduleId = 's-missing'),
    ],
    [
      'closure -> target',
      (p: CampusPack) =>
        p.closures.push({
          id: 'c-1',
          targetType: 'edge',
          targetId: 'e-missing',
          startsAt: '2026-10-01T00:00:00Z',
          reason: 'Fixture',
          reliability: 'confirmed',
        }),
    ],
    ['dictionary -> place', (p: CampusPack) => (p.searchDictionary[0]!.mapsTo.id = 'p-missing')],
  ])('unknown reference: %s', (_name, change) => {
    expect(errorCodes(run(mutate(change)))).toContain('unknown_reference');
  });

  it('a place with neither a building nor a walkway node', () => {
    const report = run(mutate((p) => delete p.places[0]!.nodeId));
    expect(errorCodes(report)).toContain('place_without_location');
  });

  it('an edge that starts and ends at the same node', () => {
    const report = run(mutate((p) => (p.pathEdges[0]!.to = p.pathEdges[0]!.from)));
    expect(errorCodes(report)).toContain('self_loop_edge');
  });

  it('an edge shorter than the straight line between its nodes (would break routing)', () => {
    const report = run(mutate((p) => (p.pathEdges[0]!.lengthM = 10)));
    expect(errorCodes(report)).toContain('edge_shorter_than_straight_line');
  });

  it('anything outside the campus boundary', () => {
    const report = run(mutate((p) => (p.landmarks[0]!.point = [0.5, 0.5])));
    expect(errorCodes(report)).toContain('outside_campus');
  });

  it('invalid campus bounds', () => {
    const report = run(mutate((p) => (p.campus.bounds = [0.01, 0, 0, 0.01])));
    expect(errorCodes(report)).toContain('invalid_bounds');
  });

  it('a self-intersecting building footprint', () => {
    const report = run(
      mutate((p) => {
        p.buildings[0]!.footprint = [
          [
            [0.0035, 0.0062],
            [0.0045, 0.0072],
            [0.0045, 0.0062],
            [0.0035, 0.0072],
            [0.0035, 0.0062],
          ],
        ];
      }),
    );
    expect(errorCodes(report)).toContain('invalid_footprint');
  });

  it('a building without any entrance', () => {
    const report = run(
      mutate((p) => (p.entrances = p.entrances.filter((e) => e.buildingId !== 'b-1'))),
    );
    expect(errorCodes(report)).toContain('building_without_entrance');
  });

  it('no main gate', () => {
    const report = run(mutate((p) => (p.mainGates = [])));
    expect(errorCodes(report)).toContain('no_main_gate');
  });

  it('a main gate id that is not an entrance', () => {
    expect(errorCodes(run(mutate((p) => (p.mainGates = ['en-nope']))))).toContain(
      'unknown_reference',
    );
  });

  it('a main gate that is a building entrance, not a gate', () => {
    expect(errorCodes(run(mutate((p) => (p.mainGates = ['en-b1-main']))))).toContain(
      'main_gate_not_a_gate',
    );
  });

  it('the same gate listed twice', () => {
    expect(errorCodes(run(mutate((p) => (p.mainGates = ['en-gate1', 'en-gate1']))))).toContain(
      'duplicate_id',
    );
  });

  it('reachability is checked only from the listed main gates', () => {
    // Cut gate 2 off from the network (staff-only path): fine if gate 2 is not a main gate.
    const cut = (p: CampusPack) =>
      (p.pathEdges.find((e) => e.id === 'e-gate2-j1')!.access = 'staff');
    expect(errorCodes(run(mutate(cut)))).toContain('unreachable_destination');
    expect(
      errorCodes(
        run(
          mutate((p) => {
            cut(p);
            p.mainGates = ['en-gate1'];
          }),
        ),
      ),
    ).not.toContain('unreachable_destination');
  });

  it('a main gate that only vehicles may use (visitors cannot walk through)', () => {
    const report = run(mutate((p) => (p.entrances[0]!.vehicleAccess = 'only')));
    expect(errorCodes(report)).toContain('main_gate_not_for_visitors');
  });

  it('a main gate that also lets vehicles through is fine', () => {
    const report = run(mutate((p) => (p.entrances[0]!.vehicleAccess = 'allowed')));
    expect(errorCodes(report)).not.toContain('main_gate_not_for_visitors');
  });

  it('a main gate that visitors may not walk through (students or staff only)', () => {
    const report = run(mutate((p) => (p.entrances[0]!.access = 'staff')));
    expect(errorCodes(report)).toContain('main_gate_not_for_visitors');
  });

  it('a disconnected walkway island that was not explicitly allowed', () => {
    const island = (p: CampusPack) => {
      p.pathNodes.push(
        { id: 'n-x1', point: [0.009, 0.009], level: 0 },
        { id: 'n-x2', point: [0.0095, 0.009], level: 0 },
      );
      p.pathEdges.push({
        ...fixtureEdge('e-x', 'n-gate1', 'n-j1', false),
        id: 'e-x',
        from: 'n-x1',
        to: 'n-x2',
        lengthM: 60,
      });
    };
    expect(errorCodes(run(mutate(island)))).toContain('disconnected_walkways');
    const allowed = run(
      mutate((p) => {
        island(p);
        p.allowedIslands = ['n-x2'];
      }),
    );
    expect(errorCodes(allowed)).not.toContain('disconnected_walkways');
  });

  it('a destination that cannot be reached from a main gate', () => {
    // Make the only path to Block 1 one-way, pointing away from it.
    const report = run(
      mutate((p) => {
        const edge = p.pathEdges.find((e) => e.id === 'e-j2-b1')!;
        Object.assign(edge, { from: 'n-b1', to: 'n-j2', oneWay: true });
      }),
    );
    expect(errorCodes(report)).toContain('unreachable_destination');
    expect(report.errors.find((e) => e.code === 'unreachable_destination')?.entity).toEqual({
      type: 'building',
      id: 'b-1',
    });
  });

  it('a destination reachable only through restricted paths', () => {
    const report = run(
      mutate((p) => (p.pathEdges.find((e) => e.id === 'e-j1-food')!.access = 'staff')),
    );
    expect(errorCodes(report)).toContain('unreachable_destination');
  });

  it('schedules that do not make sense', () => {
    const zeroLength = run(mutate((p) => (p.schedules[0]!.weekly.mon = [['09:00', '09:00']])));
    expect(errorCodes(zeroLength)).toContain('invalid_schedule');

    const backwards = run(mutate((p) => (p.scheduleExceptions[0]!.dateTo = '2026-11-01')));
    expect(errorCodes(backwards)).toContain('invalid_schedule');

    const noHours = run(mutate((p) => (p.scheduleExceptions[0]!.kind = 'special_hours')));
    expect(errorCodes(noHours)).toContain('invalid_schedule');
  });

  it('room-number templates that do not parse or do not match their own example', () => {
    expect(
      errorCodes(run(mutate((p) => (p.roomFormats[0]!.template = '{block}-{wing}')))),
    ).toContain('invalid_room_format');
    expect(errorCodes(run(mutate((p) => (p.roomFormats[0]!.example = 'abc'))))).toContain(
      'invalid_room_format',
    );
  });

  it(`a pack over the size budget (${PACK_SIZE_BUDGET_BYTES / 1024 / 1024} MB gzipped, spec §12)`, () => {
    expect(
      errorCodes(run(fixtureCampus(), { compressedSizeBytes: PACK_SIZE_BUDGET_BYTES + 1 })),
    ).toContain('too_large');
    expect(
      errorCodes(run(fixtureCampus(), { compressedSizeBytes: PACK_SIZE_BUDGET_BYTES })),
    ).not.toContain('too_large');
  });
});

describe('validatePack: warnings (data quality, spec §7)', () => {
  it('a gate without a name (people ask for gates by name)', () => {
    const report = run(mutate((p) => delete p.entrances[1]!.name));
    expect(warningCodes(report)).toContain('gate_without_name');
  });

  it('a building with no public entrance', () => {
    const report = run(
      mutate((p) =>
        p.entrances.filter((e) => e.buildingId === 'b-2').forEach((e) => (e.access = 'staff')),
      ),
    );
    expect(warningCodes(report)).toContain('building_without_public_entrance');
    expect(report.ok).toBe(true);
  });

  it('duplicate names (ignoring case and spacing)', () => {
    const report = run(mutate((p) => (p.landmarks[0]!.name = '  fixture   FOOD court ')));
    expect(warningCodes(report)).toContain('duplicate_name');
  });

  it('two places within 5 m of each other', () => {
    const report = run(mutate((p) => (p.landmarks[0]!.point = [0.00512, 0.00302])));
    expect(warningCodes(report)).toContain('duplicate_location');
  });

  it('places 20 m apart are fine', () => {
    const report = run(mutate((p) => (p.landmarks[0]!.point = [0.0053, 0.003])));
    expect(warningCodes(report)).not.toContain('duplicate_location');
  });

  it('disputed items', () => {
    const report = run(mutate((p) => (p.buildings[1]!.verificationStatus = 'disputed')));
    expect(warningCodes(report)).toContain('disputed_item');
  });

  it('stale schedules (verified more than 180 days ago)', () => {
    const report = run(mutate((p) => (p.schedules[0]!.verifiedAt = '2026-01-01T00:00:00Z')));
    expect(warningCodes(report)).toContain('stale_schedule');
  });

  it('an entrance far from its walkway node', () => {
    const report = run(mutate((p) => (p.entrances[2]!.point = [0.0042, 0.0062])));
    expect(warningCodes(report)).toContain('entrance_far_from_node');
  });
});

describe('validatePack: performance', () => {
  it('validates a ~5,000-node network quickly', () => {
    const pack = fixtureCampus();
    // A 70 x 70 grid of walkway nodes joined to the fixture network at gate 1.
    const size = 70;
    const step = 0.0001;
    const id = (x: number, y: number) => `g-${x}-${y}`;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        pack.pathNodes.push({
          id: id(x, y),
          point: [0.0015 + x * step, 0.0015 + y * step],
          level: 0,
        });
        if (x > 0)
          pack.pathEdges.push({
            ...pack.pathEdges[0]!,
            id: `ex-${x}-${y}`,
            from: id(x - 1, y),
            to: id(x, y),
            lengthM: 11.2,
          });
        if (y > 0)
          pack.pathEdges.push({
            ...pack.pathEdges[0]!,
            id: `ey-${x}-${y}`,
            from: id(x, y - 1),
            to: id(x, y),
            lengthM: 11.2,
          });
      }
    }
    pack.pathEdges.push({
      ...pack.pathEdges[0]!,
      id: 'e-grid',
      from: 'n-gate1',
      to: id(0, 0),
      lengthM: 80,
    });
    const start = performance.now();
    const report = run(pack);
    const ms = performance.now() - start;
    expect(report.errors).toEqual([]);
    expect(ms).toBeLessThan(2000);
  });
});
