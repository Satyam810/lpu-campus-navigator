import { describe, expect, it } from 'vitest';
import { createTestDb } from './harness';

describe('migrations', () => {
  it('apply cleanly to an empty Supabase-like database', async () => {
    const { db } = await createTestDb();
    const tables = await db.query<{ table_name: string }>(
      `select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        'buildings',
        'entrances',
        'places',
        'path_nodes',
        'path_edges',
        'pack_versions',
        'verification_answers',
      ]),
    );
  });
});
