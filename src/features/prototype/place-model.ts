/**
 * What the place card and route preview show, worked out from the pack with
 * the real core code (hours, routing). Pure: no React, no map.
 */
import type { LngLat } from '../../core/geo/distance';
import { getHoursStatus, type HoursStatus } from '../../core/hours/hours';
import type { CampusPack } from '../../core/pack/schema';
import type { RoutingGraph } from '../../core/routing/graph';
import { planRoute, type RouteResult } from '../../core/routing/route';
import { walksThrough } from '../../core/validate/network';
import type { Certainty } from '../../ui/certainty';

/** What a card is about. A room is shown in its own right, but directions end at its block's entrance. */
export type Target =
  | { type: 'building' | 'place' | 'gate'; id: string }
  | { type: 'room'; id: string; room: string; floor: number };

export interface WayIn {
  id: string;
  name: string;
  certainty: Certainty;
  minutes?: number;
}

export interface PlaceModel {
  target: Target;
  title: string;
  /** Set when the card is for a room: its number as written, and its floor. */
  room?: { label: string; floor: number };
  blockNo?: string;
  category: string;
  certainty: Certainty;
  /** The building whose entrances directions end at. */
  buildingId?: string;
  buildingName?: string;
  floor?: number;
  floors?: number;
  point: LngLat;
  hours?: HoursStatus;
  waysIn: WayIn[];
  bestWayIn?: string;
  verifiedAt?: string;
  /** Where the record came from, e.g. OpenStreetMap "way/354743583". */
  source: { dataSource: string; osmId?: string };
  canRoute: boolean;
}

const certaintyOf = (r: { verificationStatus: string }): Certainty =>
  r.verificationStatus === 'field_verified' ? 'verified' : 'approximate';

function centroid(ring: readonly LngLat[]): LngLat {
  const pts = ring.slice(0, -1);
  return [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
}

const hoursField = (hours: HoursStatus | undefined) => (hours ? { hours } : {});

export function routeTo(
  graph: RoutingGraph,
  target: Target,
  start: LngLat | null,
  now: Date,
  entranceId?: string,
): RouteResult {
  if (!start) return { ok: false, reason: 'unknown_start' };
  if (target.type === 'gate') return { ok: false, reason: 'unknown_destination' };
  if (target.type === 'room')
    return routeTo(graph, { type: 'building', id: target.id }, start, now, entranceId);
  return planRoute(graph, {
    start: { kind: 'point', point: start },
    destination: {
      type: target.type,
      id: target.id,
      ...(entranceId !== undefined && { entranceId }),
    },
    now,
  });
}

export function placeModel(
  pack: CampusPack,
  graph: RoutingGraph,
  target: Target,
  /** Null when we do not know where the visitor is: then no minutes and no route. */
  start: LngLat | null,
  now: Date,
): PlaceModel | undefined {
  const hoursFor = (scheduleId: string | undefined, kind: string, id: string) =>
    scheduleId === undefined
      ? undefined
      : getHoursStatus({
          schedule: pack.schedules.find((s) => s.id === scheduleId),
          exceptions: pack.scheduleExceptions,
          closures: pack.closures.filter((c) => c.targetType === kind && c.targetId === id),
          now,
        });

  if (target.type === 'gate') {
    const gate = pack.entrances.find((e) => e.id === target.id && e.kind === 'gate');
    if (!gate) return undefined;
    return {
      target,
      title: gate.name ?? gate.id,
      category: 'gate',
      certainty: certaintyOf(gate),
      point: gate.point,
      waysIn: [],
      ...hoursField(hoursFor(gate.scheduleId, 'entrance', gate.id)),
      ...(gate.verifiedAt !== undefined && { verifiedAt: gate.verifiedAt }),
      source: {
        dataSource: gate.dataSource,
        ...(gate.osmId !== undefined && { osmId: gate.osmId }),
      },
      canRoute: false,
    };
  }

  const place = target.type === 'place' ? pack.places.find((p) => p.id === target.id) : undefined;
  if (target.type === 'place' && !place) return undefined;
  const building = pack.buildings.find((b) => b.id === (place ? place.buildingId : target.id));
  if (target.type === 'building' && !building) return undefined;

  const waysIn: WayIn[] = building
    ? pack.entrances
        .filter((e) => e.buildingId === building.id && e.access === 'public' && walksThrough(e))
        .map((e) => {
          const r = routeTo(graph, { type: 'building', id: building.id }, start, now, e.id);
          return {
            id: e.id,
            name: e.name ?? e.kind,
            certainty: certaintyOf(e),
            ...(r.ok && { minutes: r.minutes }),
          };
        })
        .sort((a, b) => (a.minutes ?? 999) - (b.minutes ?? 999))
    : [];
  const best = routeTo(graph, target, start, now);

  const record = place ?? building;
  if (!record) return undefined;
  const room = target.type === 'room' ? { label: target.room, floor: target.floor } : undefined;
  return {
    target,
    title: record.name, // a room card shows its own title from `room` (translated)
    ...(room && { room }),
    ...(building?.blockNo !== undefined && { blockNo: building.blockNo }),
    category: record.category,
    certainty: certaintyOf(record),
    ...(building && { buildingId: building.id, buildingName: building.name }),
    ...(place?.floor !== undefined && { floor: place.floor }),
    ...(building?.floors !== undefined && !place && { floors: building.floors }),
    point: place ? place.point : centroid((building?.footprint[0] ?? []) as LngLat[]),
    ...hoursField(
      place
        ? hoursFor(place.scheduleId, 'place', place.id)
        : hoursFor(building?.scheduleId, 'building', building?.id ?? ''),
    ),
    waysIn,
    ...(best.ok && best.entranceId !== undefined && { bestWayIn: best.entranceId }),
    ...(record.verifiedAt !== undefined && { verifiedAt: record.verifiedAt }),
    source: {
      dataSource: record.dataSource,
      ...(record.osmId !== undefined && { osmId: record.osmId }),
    },
    canRoute: best.ok,
  };
}
