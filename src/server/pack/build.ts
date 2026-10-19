/**
 * Builds a campus pack from the database (spec §11 publishing, step 1).
 * The pack never contains `verified_by` (volunteer identities stay private).
 */
import type { CampusPack } from '../../core/pack/schema';
import { validatePack, type ValidationReport } from '../../core/validate/validate';
import type { SqlClient } from '../import-osm/apply';

const SCHEMA_VERSION = 1;
type Row = Record<string, unknown>;

/** SQL expression: timestamptz -> ISO 8601 UTC text, as the pack schema expects. */
const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const coords = (column: string) => `extensions.st_asgeojson(${column})::jsonb -> 'coordinates'`;
const provenanceColumns = `verification_status, ${iso('verified_at')} as verified_at, data_source, osm_id, ${iso('last_updated_at')} as last_updated_at`;

/** Adds `key: value` only when the value is present (pack optional fields are omitted, not null). */
function opt<K extends string>(key: K, value: unknown): Partial<Record<K, unknown>> {
  return value === null || value === undefined ? {} : ({ [key]: value } as Record<K, unknown>);
}
const num = (v: unknown) => (v === null || v === undefined ? undefined : Number(v));

function provenance(r: Row) {
  return {
    verificationStatus: r.verification_status,
    ...opt('verifiedAt', r.verified_at),
    dataSource: r.data_source,
    ...opt('osmId', r.osm_id),
    lastUpdatedAt: r.last_updated_at,
  };
}

async function rows(sql: SqlClient, text: string): Promise<Row[]> {
  return (await sql.query<Row>(text)).rows;
}

export interface BuildOptions {
  version: number;
  generatedAt: string;
  compressedSizeBytes?: number;
  now?: Date;
}

/** Reads every published table and returns the pack plus its validation report. */
export async function buildPackFromDatabase(
  sql: SqlClient,
  options: BuildOptions,
): Promise<{ pack: CampusPack | undefined; report: ValidationReport }> {
  const [settings] = await rows(
    sql,
    `select name, main_gate_ids, allowed_island_node_ids,
            extensions.st_xmin(bounds) x1, extensions.st_ymin(bounds) y1,
            extensions.st_xmax(bounds) x2, extensions.st_ymax(bounds) y2
       from public.campus_settings`,
  );
  if (!settings)
    throw new Error('campus_settings is empty: set the campus name, bounds and main gates first.');

  const pack = {
    schemaVersion: SCHEMA_VERSION,
    version: options.version,
    generatedAt: options.generatedAt,
    license: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    campus: {
      name: settings.name,
      bounds: [num(settings.x1), num(settings.y1), num(settings.x2), num(settings.y2)],
      timezone: 'Asia/Kolkata',
    },
    buildings: (
      await rows(
        sql,
        `select id, name, name_hi, block_no, aliases, category, ${coords('footprint')} footprint,
                height_m::float8 height_m, floors, schedule_id, description, photo_url, ${provenanceColumns}
           from public.buildings order by id`,
      )
    ).map((r) => ({
      id: r.id,
      name: r.name,
      ...opt('nameHi', r.name_hi),
      ...opt('blockNo', r.block_no),
      aliases: r.aliases,
      category: r.category,
      footprint: r.footprint,
      ...opt('heightM', r.height_m),
      ...opt('floors', r.floors),
      ...opt('scheduleId', r.schedule_id),
      ...opt('description', r.description),
      ...opt('photoUrl', r.photo_url),
      ...provenance(r),
    })),
    entrances: (
      await rows(
        sql,
        `select id, building_id, name, node_id, ${coords('point')} point, kind, step_free, access, vehicle_access, schedule_id, photo_url, ${provenanceColumns}
           from public.entrances order by id`,
      )
    ).map((r) => ({
      id: r.id,
      buildingId: r.building_id ?? null,
      ...opt('name', r.name),
      nodeId: r.node_id,
      point: r.point,
      kind: r.kind,
      stepFree: r.step_free ?? null,
      access: r.access,
      ...opt('vehicleAccess', r.vehicle_access),
      ...opt('scheduleId', r.schedule_id),
      ...opt('photoUrl', r.photo_url),
      ...provenance(r),
    })),
    places: (
      await rows(
        sql,
        `select id, name, name_hi, aliases, category, ${coords('point')} point, building_id, node_id, floor,
                room_from, room_to, schedule_id, ${provenanceColumns}
           from public.places order by id`,
      )
    ).map((r) => ({
      id: r.id,
      name: r.name,
      ...opt('nameHi', r.name_hi),
      aliases: r.aliases,
      category: r.category,
      point: r.point,
      ...opt('buildingId', r.building_id),
      ...opt('nodeId', r.node_id),
      ...opt('floor', r.floor),
      ...opt('roomFrom', r.room_from),
      ...opt('roomTo', r.room_to),
      ...opt('scheduleId', r.schedule_id),
      indoorNavigable: false,
      ...provenance(r),
    })),
    pathNodes: (
      await rows(
        sql,
        `select id, ${coords('point')} point, level from public.path_nodes order by id`,
      )
    ).map((r) => ({ id: r.id, point: r.point, level: r.level })),
    pathEdges: (
      await rows(
        sql,
        `select id, from_node, to_node, kind, length_m::float8 length_m, one_way, step_free, surface,
                width_m::float8 width_m, access, schedule_id, ${provenanceColumns}
           from public.path_edges order by id`,
      )
    ).map((r) => ({
      id: r.id,
      from: r.from_node,
      to: r.to_node,
      kind: r.kind,
      lengthM: r.length_m,
      oneWay: r.one_way,
      stepFree: r.step_free ?? null,
      ...opt('surface', r.surface),
      ...opt('widthM', r.width_m),
      access: r.access,
      ...opt('scheduleId', r.schedule_id),
      ...provenance(r),
    })),
    landmarks: (
      await rows(
        sql,
        `select id, name, name_hi, ${coords('point')} point, ${provenanceColumns} from public.landmarks order by id`,
      )
    ).map((r) => ({
      id: r.id,
      name: r.name,
      ...opt('nameHi', r.name_hi),
      point: r.point,
      ...provenance(r),
    })),
    qrPoints: (
      await rows(
        sql,
        `select id, label, ${coords('point')} point, heading_deg::float8 heading_deg, building_id, node_id, ${provenanceColumns}
           from public.qr_points order by id`,
      )
    ).map((r) => ({
      id: r.id,
      label: r.label,
      point: r.point,
      headingDeg: r.heading_deg,
      ...opt('buildingId', r.building_id),
      nodeId: r.node_id,
      ...provenance(r),
    })),
    schedules: (
      await rows(
        sql,
        `select id, name, weekly, timezone, verification_status, ${iso('verified_at')} verified_at, data_source from public.schedules order by id`,
      )
    ).map((r) => ({
      id: r.id,
      name: r.name,
      weekly: r.weekly,
      timezone: r.timezone,
      verificationStatus: r.verification_status,
      ...opt('verifiedAt', r.verified_at),
      dataSource: r.data_source,
    })),
    scheduleExceptions: (
      await rows(
        sql,
        `select schedule_id, date_from::text date_from, date_to::text date_to, kind, hours, reason from public.schedule_exceptions order by schedule_id, date_from`,
      )
    ).map((r) => ({
      scheduleId: r.schedule_id,
      dateFrom: r.date_from,
      dateTo: r.date_to,
      kind: r.kind,
      ...opt('hours', r.hours),
      reason: r.reason,
    })),
    closures: (
      await rows(
        sql,
        `select id, target_type, target_id, ${iso('starts_at')} starts_at, ${iso('ends_at')} ends_at, reason, reliability from public.closures order by id`,
      )
    ).map((r) => ({
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      startsAt: r.starts_at,
      ...opt('endsAt', r.ends_at),
      reason: r.reason,
      reliability: r.reliability,
    })),
    roomFormats: (
      await rows(
        sql,
        `select id, template, description, example from public.room_formats order by id`,
      )
    ).map((r) => ({
      id: r.id,
      template: r.template,
      description: r.description,
      example: r.example,
    })),
    searchDictionary: (
      await rows(
        sql,
        `select term, maps_to_type, maps_to_id, kind, verification_status from public.search_dictionary order by term`,
      )
    ).map((r) => ({
      term: r.term,
      mapsTo: { type: r.maps_to_type, id: r.maps_to_id },
      kind: r.kind,
      verificationStatus: r.verification_status,
    })),
    mainGates: settings.main_gate_ids,
    allowedIslands: settings.allowed_island_node_ids,
  };

  const report = validatePack(pack, {
    ...(options.now && { now: options.now }),
    ...(options.compressedSizeBytes !== undefined && {
      compressedSizeBytes: options.compressedSizeBytes,
    }),
  });
  // `pack` is undefined when the data fails the schema; `report.errors` says why.
  return { pack: report.pack, report };
}
