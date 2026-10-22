/**
 * Admin labels (block numbers, names, categories, nicknames, entrances, all
 * entered from memory) laid over the OpenStreetMap pack. Pure.
 * Labels never make anything verified: everything stays approximate, with
 * dataSource "manual"; the card says it was added by an admin from memory.
 */
import { distanceM, type LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';

export const LABEL_CATEGORIES = [
  'academic',
  'hostel',
  'food',
  'office',
  'sports',
  'gate',
  'other',
] as const;
export type LabelCategory = (typeof LABEL_CATEGORIES)[number];

export interface BuildingLabel {
  osmId: string;
  blockNo: string | null;
  name: string | null;
  category: LabelCategory;
  aliases: string[];
  status: 'approximate';
  source: 'admin_memory';
  updatedAt: string;
}
export interface EntranceLabel {
  id: string;
  buildingOsmId: string;
  point: LngLat;
  status: 'approximate';
  source: 'admin_memory';
}
export interface CampusLabels {
  buildings: BuildingLabel[];
  entrances: EntranceLabel[];
}

/** Pack categories the app knows (chips, card sublines). */
const PACK_CATEGORY: Record<LabelCategory, string> = {
  academic: 'academic',
  hostel: 'hostel',
  food: 'food',
  office: 'office',
  sports: 'sports',
  gate: 'gate',
  other: 'building',
};
/** An entrance further than this from every walkway is not joined (it is still shown). */
const JOIN_MAX_M = 80;

export function applyLabels(pack: CampusPack, labels: CampusLabels): CampusPack {
  if (labels.buildings.length === 0 && labels.entrances.length === 0) return pack;
  const byOsm = new Map(labels.buildings.map((l) => [l.osmId, l]));
  const buildingIdByOsm = new Map<string, string>();
  const buildings = pack.buildings.map((b) => {
    const l = b.osmId ? byOsm.get(b.osmId) : undefined;
    if (!l) return b;
    buildingIdByOsm.set(l.osmId, b.id);
    const keepsOsmName = b.name !== 'Unnamed building';
    const { blockNo: _old, ...rest } = b;
    void _old;
    return {
      ...rest,
      ...(l.blockNo && { blockNo: l.blockNo }),
      name: l.name ?? (keepsOsmName ? b.name : l.blockNo ? `Block ${l.blockNo}` : b.name),
      aliases: [...new Set([...b.aliases, ...l.aliases])].slice(0, 20),
      category: PACK_CATEGORY[l.category],
      verificationStatus: 'unverified' as const,
      dataSource: 'manual' as const,
      lastUpdatedAt: l.updatedAt,
    };
  });

  const pathNodes = [...pack.pathNodes];
  const pathEdges = [...pack.pathEdges];
  const entrances = [...pack.entrances];
  const walkway = pack.pathNodes;
  const perBuilding = new Map<string, number>();
  for (const e of labels.entrances) {
    const buildingId = buildingIdByOsm.get(e.buildingOsmId);
    if (!buildingId) continue;
    const n = (perBuilding.get(buildingId) ?? 0) + 1;
    perBuilding.set(buildingId, n);
    const nodeId = `lbl-n-${e.id}`;
    pathNodes.push({ id: nodeId, point: e.point, level: 0 });
    let nearest: { id: string; d: number } | undefined;
    for (const n of walkway) {
      const d = distanceM(e.point, n.point);
      if (!nearest || d < nearest.d) nearest = { id: n.id, d };
    }
    if (nearest && nearest.d <= JOIN_MAX_M) {
      pathEdges.push({
        id: `lbl-e-${e.id}`,
        from: nearest.id,
        to: nodeId,
        kind: 'footway',
        lengthM: Math.max(0.1, Math.ceil(nearest.d * 10) / 10),
        oneWay: false,
        stepFree: null,
        access: 'public',
        verificationStatus: 'unverified',
        dataSource: 'manual',
        lastUpdatedAt: new Date(0).toISOString(),
      });
    }
    entrances.push({
      id: `lbl-${e.id}`,
      buildingId,
      nodeId,
      point: e.point,
      // Nobody said which door this is: a plain name, and "side" only because a kind is required.
      name: `Entrance ${n}`,
      kind: 'side',
      stepFree: null,
      access: 'public',
      verificationStatus: 'unverified',
      dataSource: 'manual',
      lastUpdatedAt: new Date(0).toISOString(),
    });
  }
  return { ...pack, buildings, pathNodes, pathEdges, entrances };
}

export function labelProgress(pack: CampusPack, labels: CampusLabels) {
  const onMap = new Set(pack.buildings.map((b) => b.osmId).filter(Boolean));
  return {
    labelled: labels.buildings.filter((l) => onMap.has(l.osmId)).length,
    total: pack.buildings.length,
  };
}
