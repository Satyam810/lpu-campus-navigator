/**
 * Reads the current OSM-linked records and applies an import plan, in one
 * transaction, as the database owner (never as an API user). Runs with
 * `app.importing = on`, so the audit log records "import" and nothing is
 * locked. Never deletes.
 */
import type { ExistingRecord, Fields, ImportPlan, ImportTable } from './plan';

export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

const GEOMETRY_FIELDS = new Set(['point', 'footprint']);
/** Postgres `numeric` arrives as text; read these as plain numbers. */
const NUMERIC_FIELDS = new Set(['height_m', 'length_m']);
const REVIEW_TARGET: Record<ImportTable, string> = {
  path_nodes: 'path_node',
  buildings: 'building',
  path_edges: 'path_edge',
  entrances: 'entrance',
  places: 'place',
};
const HAS_PROVENANCE: Record<ImportTable, boolean> = {
  path_nodes: false,
  buildings: true,
  path_edges: true,
  entrances: true,
  places: true,
};
const FIELDS: Record<ImportTable, string[]> = {
  path_nodes: ['point'],
  buildings: ['name', 'block_no', 'category', 'footprint', 'height_m', 'floors'],
  path_edges: ['from_node', 'to_node', 'kind', 'length_m', 'access', 'step_free'],
  entrances: ['building_id', 'node_id', 'point', 'kind', 'access'],
  places: ['name', 'category', 'point', 'building_id', 'node_id'],
};

function toGeoJson(field: string, value: unknown): string {
  return JSON.stringify({ type: field === 'footprint' ? 'Polygon' : 'Point', coordinates: value });
}

/** SQL placeholder and parameter for one field value. */
function param(field: string, value: unknown, index: number): { sql: string; value: unknown } {
  if (GEOMETRY_FIELDS.has(field) && value !== null && value !== undefined) {
    return {
      sql: `extensions.st_setsrid(extensions.st_geomfromgeojson($${index}), 4326)`,
      value: toGeoJson(field, value),
    };
  }
  return { sql: `$${index}`, value: value ?? null };
}

export async function readExistingRecords(sql: SqlClient): Promise<ExistingRecord[]> {
  const records: ExistingRecord[] = [];
  for (const table of Object.keys(FIELDS) as ImportTable[]) {
    const columns = FIELDS[table]
      .map((f) =>
        GEOMETRY_FIELDS.has(f)
          ? `extensions.st_asgeojson(${f})::jsonb -> 'coordinates' as ${f}`
          : NUMERIC_FIELDS.has(f)
            ? `${f}::float8 as ${f}`
            : f,
      )
      .join(', ');
    const provenance = HAS_PROVENANCE[table]
      ? 'verification_status, locked_fields'
      : `'unverified'::text as verification_status, '{}'::text[] as locked_fields`;
    const { rows } = await sql.query<Record<string, unknown>>(
      `select id, osm_id, ${provenance}, ${columns} from public.${table} where osm_id is not null`,
    );
    for (const row of rows) {
      const fields: Fields = {};
      for (const f of FIELDS[table]) fields[f] = row[f] ?? null;
      records.push({
        table,
        id: String(row.id),
        osmId: String(row.osm_id),
        verificationStatus: row.verification_status as ExistingRecord['verificationStatus'],
        lockedFields: (row.locked_fields as string[]) ?? [],
        fields,
      });
    }
  }
  return records;
}

/** Applies the plan. Call inside a transaction. */
export async function applyImportPlan(sql: SqlClient, plan: ImportPlan): Promise<void> {
  // Refuses with a clear reason on a locked production database (migration 0900).
  await sql.query('select app.assert_campus_writes_allowed()');
  await sql.query(`select set_config('app.importing', 'on', true)`);

  for (const insert of plan.inserts) {
    const columns = ['id', 'osm_id', ...(HAS_PROVENANCE[insert.table] ? ['data_source'] : [])];
    const values: unknown[] = [
      insert.id,
      insert.osmId,
      ...(HAS_PROVENANCE[insert.table] ? ['osm'] : []),
    ];
    const placeholders = values.map((_, i) => `$${i + 1}`);
    for (const [field, value] of Object.entries(insert.fields)) {
      const p = param(field, value, values.length + 1);
      columns.push(field);
      placeholders.push(p.sql);
      values.push(p.value);
    }
    await sql.query(
      `insert into public.${insert.table} (${columns.join(', ')}) values (${placeholders.join(', ')})`,
      values,
    );
  }

  for (const update of plan.updates) {
    const values: unknown[] = [update.id];
    const sets = Object.entries(update.changes).map(([field, value]) => {
      const p = param(field, value, values.length + 1);
      values.push(p.value);
      return `${field} = ${p.sql}`;
    });
    await sql.query(`update public.${update.table} set ${sets.join(', ')} where id = $1`, values);
  }

  for (const review of plan.reviews) {
    await sql.query(
      `insert into public.review_items (target_type, target_id, kind, payload) values ($1, $2, $3, $4)
       on conflict (target_type, target_id, kind) where status = 'open' do update set payload = excluded.payload`,
      [REVIEW_TARGET[review.table], review.id, review.kind, JSON.stringify(review.payload)],
    );
  }

  await sql.query(
    `insert into public.audit_log (actor, action, entity, entity_id, diff) values (null, 'import', 'osm_import', null, $1)`,
    [JSON.stringify(plan.report)],
  );
}
