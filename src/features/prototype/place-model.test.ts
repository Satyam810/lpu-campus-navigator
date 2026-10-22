import { describe, expect, it } from 'vitest';
import { buildRoutingGraph } from '../../core/routing/graph';
import { placeModel, routeTo } from './place-model';
import { SAMPLE_START, sampleCampus } from './sample-campus';

const pack = sampleCampus();
const graph = buildRoutingGraph(pack);
const monday10 = new Date('2026-10-19T10:00:00+05:30');

describe('place model', () => {
  it('Block 34: plate, ways in a visitor may use (never the staff door), shortest first', () => {
    const m = placeModel(pack, graph, { type: 'building', id: 'b-34' }, SAMPLE_START, monday10)!;
    expect(m.title).toBe('Block 34');
    expect(m.blockNo).toBe('34');
    expect(m.waysIn.map((w) => w.id)).toEqual(['en-34-main', 'en-34-east']);
    expect(m.waysIn[0]).toMatchObject({ certainty: 'verified' });
    expect(m.waysIn[1]).toMatchObject({ certainty: 'approximate' });
    expect(m.waysIn[0]!.minutes).toBeLessThanOrEqual(m.waysIn[1]!.minutes!);
    expect(m.bestWayIn).toBe('en-34-main');
    expect(m.hours?.state).toBe('open');
  });

  it('a place inside a block shows its block and floor, and its ways in are the block’s', () => {
    const m = placeModel(pack, graph, { type: 'place', id: 'p-library' }, SAMPLE_START, monday10)!;
    expect(m).toMatchObject({
      title: 'Central Library',
      blockNo: '33',
      buildingId: 'b-33',
      floor: 0,
    });
    expect(m.waysIn.map((w) => w.id)).toEqual(['en-33-main']);
  });

  it('a room search opens a ROOM card: its own title, its floor and block, the block’s ways in', () => {
    const m = placeModel(
      pack,
      graph,
      { type: 'room', id: 'b-34', room: '34-201', floor: 2 },
      SAMPLE_START,
      monday10,
    )!;
    expect(m).toMatchObject({
      room: { label: '34-201', floor: 2 },
      blockNo: '34',
      buildingId: 'b-34',
      buildingName: 'Block 34',
      canRoute: true,
    });
    expect(m.waysIn.map((w) => w.id)).toEqual(['en-34-main', 'en-34-east']);
  });

  it('a block search keeps the block card', () => {
    const m = placeModel(pack, graph, { type: 'building', id: 'b-34' }, SAMPLE_START, monday10)!;
    expect(m.title).toBe('Block 34');
    expect(m.room).toBeUndefined();
  });

  it('without a start point (no location yet): ways in listed, no walking minutes, no route', () => {
    const m = placeModel(pack, graph, { type: 'building', id: 'b-34' }, null, monday10)!;
    expect(m.waysIn.map((w) => w.id)).toEqual(['en-34-main', 'en-34-east']);
    expect(m.waysIn.every((w) => w.minutes === undefined)).toBe(true);
    expect(m.canRoute).toBe(false);
  });

  it('gates are shown but not routed to', () => {
    const m = placeModel(pack, graph, { type: 'gate', id: 'en-gate-1' }, SAMPLE_START, monday10)!;
    expect(m).toMatchObject({ title: 'Sample Gate 1', canRoute: false, waysIn: [] });
  });

  it('routes to a chosen way in', () => {
    const r = routeTo(
      graph,
      { type: 'building', id: 'b-34' },
      SAMPLE_START,
      monday10,
      'en-34-east',
    );
    expect(r).toMatchObject({ ok: true, entranceId: 'en-34-east' });
  });
});
