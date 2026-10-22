import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { distanceM } from '../../core/geo/distance';
import { campusPackSchema } from '../../core/pack/schema';
import { buildRoutingGraph } from '../../core/routing/graph';
import { planRoute } from '../../core/routing/route';
import { createSearchIndex } from '../../core/search/search';
import { applyLabels, labelProgress, type CampusLabels } from './apply-labels';

const lpu = campusPackSchema.parse(
  JSON.parse(readFileSync('public/data/lpu-osm.pack.json', 'utf8')),
);
const unnamed = lpu.buildings.find((b) => b.name === 'Unnamed building')!;
const named = lpu.buildings.find((b) => b.name === 'Lovely Institute of Technology')!;
const ring = unnamed.footprint[0]!;

const labels: CampusLabels = {
  buildings: [
    {
      osmId: unnamed.osmId!,
      blockNo: '34',
      name: null,
      category: 'academic',
      aliases: ['science block'],
      status: 'approximate',
      source: 'admin_memory',
      updatedAt: '2026-10-22T10:00:00Z',
    },
    {
      osmId: named.osmId!,
      blockNo: '27',
      name: null,
      category: 'academic',
      aliases: [],
      status: 'approximate',
      source: 'admin_memory',
      updatedAt: '2026-10-22T10:00:00Z',
    },
    {
      osmId: 'way/1',
      blockNo: '99',
      name: null,
      category: 'other',
      aliases: [],
      status: 'approximate',
      source: 'admin_memory',
      updatedAt: '2026-10-22T10:00:00Z',
    },
  ],
  entrances: [
    {
      id: 'e1',
      buildingOsmId: unnamed.osmId!,
      point: ring[0]!,
      status: 'approximate',
      source: 'admin_memory',
    },
  ],
};

describe('applyLabels', () => {
  const pack = applyLabels(lpu, labels);
  const b34 = pack.buildings.find((b) => b.osmId === unnamed.osmId)!;

  it('a labelled building gets its block number, a name from it, nicknames and category', () => {
    expect(b34).toMatchObject({
      blockNo: '34',
      name: 'Block 34',
      aliases: ['science block'],
      category: 'academic',
    });
  });

  it('keeps the OSM name when the label has none', () => {
    expect(pack.buildings.find((b) => b.osmId === named.osmId)).toMatchObject({
      name: 'Lovely Institute of Technology',
      blockNo: '27',
    });
  });

  it('labels never make anything verified: approximate, entered by hand', () => {
    expect(b34.verificationStatus).toBe('unverified');
    expect(b34.dataSource).toBe('manual');
    const e = pack.entrances.find((x) => x.buildingId === b34.id)!;
    expect(e.verificationStatus).toBe('unverified');
    expect(e.dataSource).toBe('manual');
  });

  it('ignores labels for buildings that are not on this map', () => {
    expect(pack.buildings.some((b) => b.blockNo === '99')).toBe(false);
  });

  it('search finds a labelled block by number and by nickname', () => {
    const index = createSearchIndex(pack);
    expect(index.search('34').results[0]?.target.id).toBe(b34.id);
    expect(index.search('science block').results[0]?.target.id).toBe(b34.id);
  });

  it('a marked entrance joins the nearest walkway, so a route can end there', () => {
    expect(pack.pathEdges.some((e) => e.id === 'lbl-e-e1')).toBe(true);
    const graph = buildRoutingGraph(pack);
    const entrance = labels.entrances[0]!.point;
    // Walkway points 50 m or more away (closer counts as "already there").
    const starts = pack.pathNodes
      .filter((n) => !n.id.startsWith('lbl-') && distanceM(n.point, entrance) >= 50)
      .sort((x, y) => distanceM(x.point, entrance) - distanceM(y.point, entrance))
      .slice(0, 10);
    const routes = starts.map((n) =>
      planRoute(graph, {
        start: { kind: 'point', point: n.point },
        destination: { type: 'building', id: b34.id },
        now: new Date('2026-10-22T10:00:00+05:30'),
      }),
    );
    expect(routes.some((r) => r.ok && r.entranceId === 'lbl-e1')).toBe(true);
  });

  it('names marked entrances plainly ("Entrance 1"), never guessing main or side', () => {
    const out = applyLabels(lpu, labels);
    const e = out.entrances.find((x) => x.id === 'lbl-e1');
    expect(e?.name).toBe('Entrance 1');
  });

  it('counts progress: labelled buildings out of all buildings', () => {
    expect(labelProgress(lpu, labels)).toEqual({ labelled: 2, total: lpu.buildings.length });
  });

  it('with no labels, the pack is unchanged', () => {
    expect(applyLabels(lpu, { buildings: [], entrances: [] })).toEqual(lpu);
  });
});
