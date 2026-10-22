/**
 * Which campus the prototype shows:
 *  - default: the real LPU campus from OpenStreetMap (public/data/lpu-osm.pack.json,
 *    made by `npm run osm:pack`): every item unverified, shown as approximate,
 *    credited to OpenStreetMap; nothing added that OSM does not have;
 *  - `?data=sample`: the made-up sample campus (used by the tests).
 */
import type { LngLat } from '../../core/geo/distance';
import { campusPackSchema, type CampusPack } from '../../core/pack/schema';
import { buildRoutingGraph, type RoutingGraph } from '../../core/routing/graph';
import { createSearchIndex, type SearchIndex } from '../../core/search/search';
import { applyLabels, type CampusLabels } from '../labels/apply-labels';
import { createLabelsApi } from '../labels/labels-api';
import { SAMPLE_LAWNS, SAMPLE_START, sampleCampus, sampleToLngLat } from './sample-campus';

export const LPU_PACK_URL = '/data/lpu-osm.pack.json';

export interface CampusData {
  kind: 'sample' | 'osm';
  pack: CampusPack;
  lawns: LngLat[][];
  /** Where "you" are. Null until real location arrives (M5b): no routes then. */
  start: LngLat | null;
  graph: RoutingGraph;
  index: SearchIndex;
  /** The OpenStreetMap pack before labels, and the labels laid over it (real campus only). */
  osmPack?: CampusPack;
  labels?: CampusLabels;
}

export function dataChoice(search: string): 'sample' | 'lpu' {
  return new URLSearchParams(search).get('data') === 'sample' ? 'sample' : 'lpu';
}

export const withIndexes = (
  kind: CampusData['kind'],
  pack: CampusPack,
  lawns: LngLat[][],
  start: LngLat | null,
): CampusData => ({
  kind,
  pack,
  lawns,
  start,
  graph: buildRoutingGraph(pack),
  index: createSearchIndex(pack),
});

let sample: CampusData | undefined;
export function sampleData(): CampusData {
  sample ??= withIndexes(
    'sample',
    sampleCampus(),
    SAMPLE_LAWNS.map((ring) => ring.map(sampleToLngLat)),
    SAMPLE_START,
  );
  return sample;
}

/** OSM pack plus admin labels (approximate). Labels are optional: without them the map still works. */
export async function loadLpuData(fetcher: typeof fetch = fetch): Promise<CampusData> {
  const [res, labels] = await Promise.all([
    fetcher(LPU_PACK_URL),
    createLabelsApi(fetcher, null).fetchLabels(),
  ]);
  if (!res.ok) throw new Error(`Campus data not available (${res.status})`);
  const parsed = campusPackSchema.safeParse(await res.json());
  if (!parsed.success) throw new Error('Campus data is not valid');
  return {
    ...withIndexes('osm', applyLabels(parsed.data, labels), [], null),
    osmPack: parsed.data,
    labels,
  };
}
