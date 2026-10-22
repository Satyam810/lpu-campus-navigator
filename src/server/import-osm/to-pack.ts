/**
 * OpenStreetMap data → a campus pack the app can show before anything is
 * checked on the ground (spec §7). Map data © OpenStreetMap contributors (ODbL).
 *
 * Honesty rules (plan non-negotiable 3):
 *  - every item is `unverified`, `dataSource: osm`, with its OSM id, so the app
 *    shows it as approximate;
 *  - nothing is invented: no names, block numbers, entrances, gates, hours or
 *    heights that OSM does not have; buildings without a name are marked
 *    unnamed, and a drawing height is not stored as data;
 *  - main gates are left empty for Satyam to choose on campus.
 */
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';

type RoomFormat = CampusPack['roomFormats'][number];
import type { ConvertResult } from './convert';
import { recordId } from './plan';

import { UNNAMED_BUILDING } from '../../core/pack/names';

export { UNNAMED_BUILDING };

export interface OsmPackOptions {
  boundary: LngLat[];
  /** When the OSM data was downloaded (ISO time); every record's lastUpdatedAt. */
  fetchedAt: string;
  /** Confirmed on campus (data/lpu/room-formats.json). */
  roomFormats: RoomFormat[];
  name?: string;
}

export function osmToPack(osm: ConvertResult, o: OsmPackOptions): CampusPack {
  const from = {
    verificationStatus: 'unverified',
    dataSource: 'osm',
    lastUpdatedAt: o.fetchedAt,
  } as const;
  const xs = o.boundary.map((p) => p[0]);
  const ys = o.boundary.map((p) => p[1]);
  const node = (osmId: string) => recordId(osmId);
  return {
    schemaVersion: 1,
    version: 1,
    generatedAt: o.fetchedAt,
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    campus: {
      name: o.name ?? 'Lovely Professional University',
      bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      timezone: 'Asia/Kolkata',
    },
    buildings: osm.buildings.map((b) => ({
      ...from,
      osmId: b.osmId,
      id: recordId(b.osmId),
      name: b.nameFromOsm ? b.name : UNNAMED_BUILDING,
      ...(b.blockNo !== undefined && { blockNo: b.blockNo }),
      aliases: [],
      category: b.category,
      footprint: b.footprint,
      ...(b.heightFromOsm && { heightM: b.heightM }),
      ...(b.floors !== undefined && { floors: b.floors }),
    })),
    entrances: osm.entrances.map((e) => ({
      ...from,
      osmId: e.osmId,
      id: recordId(e.osmId),
      buildingId: e.buildingOsmId ? recordId(e.buildingOsmId) : null,
      ...(e.name !== undefined && { name: e.name }),
      nodeId: node(e.nodeOsmId),
      point: e.point,
      kind: e.kind,
      stepFree: null,
      access: e.access,
    })),
    places: osm.places.map((p) => ({
      ...from,
      osmId: p.osmId,
      id: recordId(p.osmId),
      name: p.name,
      aliases: [],
      category: p.category,
      point: p.point,
      ...(p.buildingOsmId !== undefined && { buildingId: recordId(p.buildingOsmId) }),
      ...(p.nodeOsmId !== undefined && { nodeId: node(p.nodeOsmId) }),
      indoorNavigable: false as const,
    })),
    pathNodes: osm.nodes.map((n) => ({ id: node(n.osmId), point: n.point, level: 0 })),
    pathEdges: osm.edges.map((e) => ({
      ...from,
      osmId: e.osmId,
      id: recordId(e.osmId),
      from: node(e.from),
      to: node(e.to),
      kind: e.kind,
      lengthM: e.lengthM,
      oneWay: false,
      stepFree: e.stepFree,
      access: e.access,
    })),
    landmarks: [],
    qrPoints: [],
    schedules: [],
    scheduleExceptions: [],
    closures: [],
    roomFormats: o.roomFormats,
    searchDictionary: [],
    mainGates: [],
    allowedIslands: [],
  };
}

/** Plain-language list of what is missing, for checking on campus. */
export function missingFromOsm(pack: CampusPack): string[] {
  const b = pack.buildings;
  const named = b.filter((x) => x.name !== UNNAMED_BUILDING).length;
  const numbered = b.filter((x) => x.blockNo).length;
  const gates = pack.entrances.filter((e) => e.kind === 'gate').length;
  const doors = pack.entrances.filter((e) => e.kind !== 'gate').length;
  const withDoor = new Set(pack.entrances.map((e) => e.buildingId)).size;
  const heights = b.filter((x) => x.heightM !== undefined).length;
  return [
    `Block numbers: ${numbered} of ${b.length} buildings have one in OSM. Each block's number needs checking on campus.`,
    `Building names: ${named} of ${b.length} buildings have a name in OSM; ${b.length - named} are unnamed.`,
    `Building entrances: ${doors} in OSM (${withDoor} buildings). Directions need at least one entrance per building.`,
    `Gates: ${gates} in OSM. The six entry gates (names, who may use each, vehicles) and the 1–2 main gates for visitors are still to be chosen.`,
    `Opening hours: none in OSM for any building or place.`,
    `Heights: ${heights} of ${b.length} buildings have a height or floor count in OSM; the rest are drawn at a default height.`,
    `Places (food, ATM, library…): ${pack.places.length} in OSM.`,
    `Everything is unverified: walkways, shapes and positions are approximate until checked on the ground.`,
  ];
}
