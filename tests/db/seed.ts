/**
 * SYNTHETIC TEST DATA, NOT LPU: a tiny campus near 0°N 0°E for database tests.
 * Zone "Fixture North" covers latitude 0.005–0.01; everything else is outside it.
 */
/** Anything with a query method: PGlite in tests, postgres.js against a real Supabase. */
interface Db {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

export const pt = (lng: number, lat: number) => `SRID=4326;POINT(${lng} ${lat})`;
export const square = (lng: number, lat: number, h = 0.0005) =>
  `SRID=4326;POLYGON((${lng - h} ${lat - h},${lng + h} ${lat - h},${lng + h} ${lat + h},${lng - h} ${lat + h},${lng - h} ${lat - h}))`;

/** Inserts the fixture as the database owner (bypasses security, like a migration would). */
export async function seedFixture(db: Db) {
  await db.query(
    `insert into public.campus_settings (name, bounds, main_gate_ids)
     values ('Fixture Campus (synthetic test data)', 'SRID=4326;POLYGON((0 0,0.01 0,0.01 0.01,0 0.01,0 0))', '{en-gate}')`,
  );
  await db.query(
    `insert into public.path_nodes (id, point) values
    ('n-gate', $1), ('n-south', $2), ('n-north', $3), ('n-b-north', $4), ('n-b-south', $5)`,
    [pt(0.001, 0.001), pt(0.005, 0.003), pt(0.005, 0.007), pt(0.004, 0.008), pt(0.006, 0.002)],
  );
  await db.query(
    `insert into public.buildings (id, name, block_no, footprint) values
    ('b-north', 'Fixture North Hall', '1', $1),
    ('b-south', 'Fixture South Hall', '2', $2)`,
    [square(0.004, 0.0085), square(0.006, 0.0015)],
  );
  await db.query(
    `insert into public.entrances (id, building_id, node_id, point, kind) values
    ('en-gate', null, 'n-gate', $1, 'gate'),
    ('en-north', 'b-north', 'n-b-north', $2, 'main'),
    ('en-south', 'b-south', 'n-b-south', $3, 'main')`,
    [pt(0.001, 0.001), pt(0.004, 0.008), pt(0.006, 0.002)],
  );
  await db.query(`insert into public.path_edges (id, from_node, to_node, length_m) values
    ('e-gate-south', 'n-gate', 'n-south', 500),
    ('e-south-north', 'n-south', 'n-north', 450),
    ('e-north-b', 'n-north', 'n-b-north', 160),
    ('e-south-b', 'n-south', 'n-b-south', 160)`);
  await db.query(
    `insert into public.places (id, name, category, point, node_id) values
    ('p-north-cafe', 'Fixture North Cafe', 'food', $1, 'n-north'),
    ('p-south-atm', 'Fixture South ATM', 'atm', $2, 'n-south')`,
    [pt(0.0051, 0.007), pt(0.0051, 0.003)],
  );
  await db.query(`insert into public.zones (id, name, area) values
    ('z-north', 'Fixture North', 'SRID=4326;POLYGON((0 0.005,0.01 0.005,0.01 0.01,0 0.01,0 0.005))')`);
}

export async function assignZone(db: Db, userId: string, zoneId = 'z-north') {
  await db.query('insert into public.zone_assignments (zone_id, user_id) values ($1, $2)', [
    zoneId,
    userId,
  ]);
}
