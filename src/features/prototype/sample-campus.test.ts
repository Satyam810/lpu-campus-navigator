/**
 * The prototype's sample campus is a valid pack, and the real search and
 * routing code answers the flows the prototype demonstrates.
 */
import { describe, expect, it } from 'vitest';
import { campusPackSchema } from '../../core/pack/schema';
import { buildRoutingGraph } from '../../core/routing/graph';
import { planRoute } from '../../core/routing/route';
import { createSearchIndex } from '../../core/search/search';
import { validatePack } from '../../core/validate/validate';
import { SAMPLE_START, sampleCampus } from './sample-campus';

const pack = sampleCampus();
const now = new Date('2026-10-19T10:00:00+05:30'); // a Monday morning

describe('sample campus', () => {
  it('is a valid campus pack with no validation errors', () => {
    expect(campusPackSchema.safeParse(pack).success).toBe(true);
    const report = validatePack(pack, { now });
    expect(report.errors).toEqual([]);
  });

  it('says it is sample data, and sits far from LPU', () => {
    expect(pack.campus.name).toMatch(/sample/i);
    const [lng, lat] = SAMPLE_START;
    expect(Math.abs(lng)).toBeLessThan(1);
    expect(Math.abs(lat)).toBeLessThan(1);
  });

  it.each([
    ['34', 'b-34'],
    ['34-201', 'b-34'],
    ['library', 'p-library'],
    ['bh2', 'b-bh2'],
  ])('search "%s" finds %s first', (q, id) => {
    const r = createSearchIndex(pack).search(q);
    expect(r.results[0]?.target.id).toBe(id);
  });

  it('34-201 says directions end at the Block 34 entrance, room on floor 2', () => {
    const top = createSearchIndex(pack).search('34-201').results[0];
    expect(top?.endsAt).toMatchObject({ kind: 'entrance', buildingId: 'b-34', room: { floor: 2 } });
  });

  it('routes from the sample start to the Block 34 main entrance', () => {
    const r = planRoute(buildRoutingGraph(pack), {
      start: { kind: 'point', point: SAMPLE_START },
      destination: { type: 'building', id: 'b-34' },
      now,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entranceId).toBe('en-34-main');
    expect(r.minutes).toBeGreaterThan(1);
    expect(r.minutes).toBeLessThan(10);
  });

  it('can route to the (approximate) east entrance instead, and never to the staff door', () => {
    const graph = buildRoutingGraph(pack);
    const to = (entranceId: string) =>
      planRoute(graph, {
        start: { kind: 'point', point: SAMPLE_START },
        destination: { type: 'building', id: 'b-34', entranceId },
        now,
      });
    expect(to('en-34-east')).toMatchObject({ ok: true, entranceId: 'en-34-east' });
    expect(to('en-34-staff')).toMatchObject({ ok: false, reason: 'no_public_entrance' });
  });
});
