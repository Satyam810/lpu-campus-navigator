/**
 * Campus pack format, schema version 1 (spec §6).
 *
 * The pack is the single file the public app downloads: every building,
 * entrance, place, walkway, QR board and schedule, each with its verification
 * status. It is built from the database at publish time (M4).
 *
 * Objects are strict (unknown fields are rejected) so that private fields such
 * as `verifiedBy` can never slip into a public pack, and so that any change to
 * the format forces a new schema version.
 */
import { z } from 'zod';
import { campusPackFileName } from './cache-policy';

// ---------- building blocks ----------

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'ids use letters, digits, - and _ only');
const text = (max: number) => z.string().trim().min(1).max(max);
const finite = z.number().finite();

/** [longitude, latitude] in degrees, GeoJSON order. */
export const lngLatSchema = z.tuple([finite.min(-180).max(180), finite.min(-90).max(90)]);

const ring = z
  .array(lngLatSchema)
  .min(4)
  .max(2000)
  .refine(
    (pts) => {
      const first = pts[0];
      const last = pts[pts.length - 1];
      return (
        first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1]
      );
    },
    { message: 'polygon ring must be closed (first point = last point)' },
  );
/** GeoJSON Polygon coordinates: outer ring, then optional holes. */
const polygon = z.array(ring).min(1).max(20);

/** "HH:MM", 00:00–23:59, plus "24:00" meaning end of day. */
export const timeOfDaySchema = z
  .string()
  .regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/, 'time must be HH:MM');
const interval = z.tuple([timeOfDaySchema, timeOfDaySchema]);
const intervals = z.array(interval).max(8);

export const verificationStatusSchema = z.enum(['unverified', 'field_verified', 'disputed']);
const dataSource = z.enum(['osm', 'manual', 'volunteer', 'university']);
const access = z.enum(['public', 'students', 'staff', 'restricted']);
const isoDateTime = z.iso.datetime({ offset: true });
const isoDate = z.iso.date();

/** Provenance columns (spec §6.1), minus `verifiedBy` (volunteer identity stays private). */
const provenance = {
  verificationStatus: verificationStatusSchema,
  verifiedAt: isoDateTime.optional(),
  dataSource,
  osmId: z.string().max(32).optional(),
  lastUpdatedAt: isoDateTime,
};

const requireVerifiedAt = (r: { verificationStatus: string; verifiedAt?: string | undefined }) =>
  r.verificationStatus !== 'field_verified' || r.verifiedAt !== undefined;
const VERIFIED_AT_REQUIRED = {
  message: 'field_verified records need verifiedAt',
  path: ['verifiedAt'],
};

// ---------- records ----------

export const buildingSchema = z
  .strictObject({
    ...provenance,
    id,
    name: text(120),
    nameHi: text(120).optional(),
    blockNo: text(16).optional(),
    aliases: z.array(text(60)).max(20),
    category: text(40),
    footprint: polygon,
    heightM: finite.positive().max(300).optional(),
    floors: z.number().int().min(0).max(80).optional(),
    scheduleId: id.optional(),
    description: text(1000).optional(),
    photoUrl: z.url().max(500).optional(),
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const entranceSchema = z
  .strictObject({
    ...provenance,
    id,
    /** null for campus gates. */
    buildingId: id.nullable(),
    /** e.g. "Gate 1"; expected for gates (people ask for gates by name). */
    name: text(80).optional(),
    /** The walkway node at this entrance; routes end here. */
    nodeId: id,
    point: lngLatSchema,
    kind: z.enum(['main', 'side', 'gate', 'service']),
    stepFree: z.boolean().nullable(),
    /** Who may walk through: public = visitors, students and staff; students = students and staff (ID). */
    access,
    /** Vehicles: none, allowed (vehicles too), only (no walking). Omitted = unknown (never guessed). */
    vehicleAccess: z.enum(['none', 'allowed', 'only']).optional(),
    scheduleId: id.optional(),
    photoUrl: z.url().max(500).optional(),
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const placeSchema = z
  .strictObject({
    ...provenance,
    id,
    name: text(120),
    nameHi: text(120).optional(),
    aliases: z.array(text(60)).max(20),
    category: text(40),
    point: lngLatSchema,
    /** Inside a building: directions end at that building's entrance. */
    buildingId: id.optional(),
    /** Outdoor place: directions end at this walkway node. */
    nodeId: id.optional(),
    floor: z.number().int().min(-5).max(80).optional(),
    roomFrom: text(16).optional(),
    roomTo: text(16).optional(),
    scheduleId: id.optional(),
    /** Always false until indoor routing exists (R4). */
    indoorNavigable: z.literal(false),
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const pathNodeSchema = z.strictObject({
  id,
  point: lngLatSchema,
  /** 0 = outdoor; other levels reserved for indoor floors (R4). */
  level: z.number().int().min(-5).max(80),
});

export const pathEdgeSchema = z
  .strictObject({
    ...provenance,
    id,
    from: id,
    to: id,
    kind: z.enum([
      'road',
      'footway',
      'covered',
      'stairs',
      'ramp',
      'lift',
      'indoor_corridor',
      'floor_transition',
    ]),
    lengthM: finite.positive().max(5000),
    oneWay: z.boolean(),
    /** null = unknown. A route is never called step-free unless every edge is true. */
    stepFree: z.boolean().nullable(),
    surface: text(30).optional(),
    widthM: finite.positive().max(100).optional(),
    access,
    scheduleId: id.optional(),
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const landmarkSchema = z
  .strictObject({
    ...provenance,
    id,
    name: text(120),
    nameHi: text(120).optional(),
    point: lngLatSchema,
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const qrPointSchema = z
  .strictObject({
    ...provenance,
    /** The short code printed on the board, used in /q/:code. */
    id: z.string().regex(/^[A-Z0-9]{3,12}$/, 'QR codes are 3–12 capital letters or digits'),
    label: text(120),
    point: lngLatSchema,
    headingDeg: finite.min(0).lt(360),
    buildingId: id.optional(),
    nodeId: id,
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const weekdaySchema = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
export type Weekday = z.infer<typeof weekdaySchema>;

export const scheduleSchema = z
  .strictObject({
    id,
    name: text(120),
    /** Missing day = closed that day. End before start = runs past midnight. */
    weekly: z.partialRecord(weekdaySchema, intervals),
    timezone: z.literal('Asia/Kolkata'),
    verificationStatus: verificationStatusSchema,
    verifiedAt: isoDateTime.optional(),
    dataSource,
  })
  .refine(requireVerifiedAt, VERIFIED_AT_REQUIRED);

export const scheduleExceptionSchema = z.strictObject({
  scheduleId: id,
  dateFrom: isoDate,
  dateTo: isoDate,
  kind: z.enum(['closed', 'open', 'special_hours']),
  /** Required for special_hours; for "open", omitted means open all day. */
  hours: intervals.optional(),
  reason: text(200),
});

export const closureSchema = z.strictObject({
  id,
  targetType: z.enum(['building', 'entrance', 'edge', 'place']),
  targetId: id,
  startsAt: isoDateTime,
  endsAt: isoDateTime.optional(),
  reason: text(200),
  /** Only confirmed closures block routes; reported ones show a warning. */
  reliability: z.enum(['confirmed', 'reported']),
});

export const roomFormatSchema = z.strictObject({
  id,
  /** Safe template such as "{block}-{floor:1}{room:2}" (see room-format.ts); never a regex. */
  template: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[A-Za-z0-9{}:\-./ ]+$/, 'templates use fields, letters and - . / or space'),
  description: text(200),
  example: text(32),
});

export const searchDictionaryEntrySchema = z.strictObject({
  term: text(60),
  mapsTo: z.strictObject({
    type: z.enum(['building', 'place', 'landmark', 'category']),
    id,
  }),
  kind: z.enum(['alias', 'nickname', 'hinglish', 'abbrev']),
  verificationStatus: verificationStatusSchema,
});

// ---------- the pack ----------

export const campusPackSchema = z.strictObject({
  schemaVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  generatedAt: isoDateTime,
  license: z.literal('ODbL-1.0'),
  attribution: text(200),
  campus: z.strictObject({
    name: text(120),
    /** [minLng, minLat, maxLng, maxLat] */
    bounds: z.tuple([finite, finite, finite, finite]),
    timezone: z.literal('Asia/Kolkata'),
  }),
  buildings: z.array(buildingSchema).max(2000),
  entrances: z.array(entranceSchema).max(10000),
  places: z.array(placeSchema).max(10000),
  pathNodes: z.array(pathNodeSchema).max(50000),
  pathEdges: z.array(pathEdgeSchema).max(100000),
  landmarks: z.array(landmarkSchema).max(5000),
  qrPoints: z.array(qrPointSchema).max(2000),
  schedules: z.array(scheduleSchema).max(2000),
  scheduleExceptions: z.array(scheduleExceptionSchema).max(10000),
  closures: z.array(closureSchema).max(5000),
  roomFormats: z.array(roomFormatSchema).max(50),
  searchDictionary: z.array(searchDictionaryEntrySchema).max(20000),
  /**
   * The main campus gates (entrance ids, kind "gate"), chosen by hand after
   * checking on campus. The ground-truth rule (§6.3) and reachability checks
   * start from these. A short list: 1–2 expected, at most 3.
   */
  mainGates: z.array(id).max(3),
  /** Walkway islands allowed to be disconnected: any island containing one of these node ids. */
  allowedIslands: z.array(id).max(500),
});

export type CampusPack = z.infer<typeof campusPackSchema>;
export type Building = z.infer<typeof buildingSchema>;
export type Entrance = z.infer<typeof entranceSchema>;
export type Place = z.infer<typeof placeSchema>;
export type PathNode = z.infer<typeof pathNodeSchema>;
export type PathEdge = z.infer<typeof pathEdgeSchema>;
export type Landmark = z.infer<typeof landmarkSchema>;
export type QrPoint = z.infer<typeof qrPointSchema>;
export type Schedule = z.infer<typeof scheduleSchema>;
export type ScheduleException = z.infer<typeof scheduleExceptionSchema>;
export type Closure = z.infer<typeof closureSchema>;
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

// ---------- the manifest ----------

/** pack-manifest.json: tells clients which immutable pack file is current. */
export const packManifestSchema = z
  .strictObject({
    schemaVersion: z.number().int().positive(),
    version: z.number().int().positive(),
    file: z.string().regex(/^campus-pack-v\d+\.json\.gz$/),
    /** SHA-256 (hex) of the UNCOMPRESSED pack JSON, so it can be checked however it was transported. */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    /** Size of the compressed file in bytes. */
    sizeBytes: z.number().int().positive(),
    publishedAt: isoDateTime,
  })
  .refine((m) => m.file === campusPackFileName(m.version), {
    message: 'file name must match the version',
    path: ['file'],
  });

export type PackManifest = z.infer<typeof packManifestSchema>;
