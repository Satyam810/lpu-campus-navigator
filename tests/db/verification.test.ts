/**
 * Volunteer verification rules (spec §7):
 * two independent agreeing confirmations -> field_verified; conflicting answers -> disputed;
 * agreed "move it" / "doesn't exist" -> review queue (never applied automatically).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb, type TestUser } from './harness';
import { assignZone, pt, seedFixture } from './seed';

let t: TestDb;
let a: TestUser;
let b: TestUser;
let c: TestUser;

beforeEach(async () => {
  t = await createTestDb();
  await seedFixture(t.db);
  a = await t.createUser('verifier');
  b = await t.createUser('verifier');
  c = await t.createUser('verifier');
  for (const u of [a, b, c]) await assignZone(t.db, u.id);
});

async function answer(
  user: TestUser,
  targetType: string,
  targetId: string,
  value: 'confirm' | 'move' | 'not_exists',
  point?: string,
) {
  await t.asUser(user, (tx) =>
    tx.query(
      `insert into public.verification_answers (target_type, target_id, answer, proposed_point) values ($1, $2, $3, $4)`,
      [targetType, targetId, value, point ?? null],
    ),
  );
}
const status = async (table: string, id: string) =>
  (
    await t.db.query<{
      verification_status: string;
      verified_by: string | null;
      verified_at: string | null;
    }>(`select verification_status, verified_by, verified_at from public.${table} where id = $1`, [
      id,
    ])
  ).rows[0];
const reviews = async (targetId: string) =>
  (
    await t.db.query<{ kind: string; status: string; payload: Record<string, unknown> }>(
      `select kind, status, payload from public.review_items where target_id = $1 order by kind`,
      [targetId],
    )
  ).rows;

describe('verification rules', () => {
  it('one confirmation is not enough', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('unverified');
  });

  it('two confirmations from different people -> field_verified, recording who and when', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    await answer(b, 'place', 'p-north-cafe', 'confirm');
    const s = await status('places', 'p-north-cafe');
    expect(s?.verification_status).toBe('field_verified');
    expect(s?.verified_by).toBe(b.id);
    expect(s?.verified_at).not.toBeNull();
  });

  it('the verification is written to the audit log', async () => {
    await answer(a, 'building', 'b-north', 'confirm');
    await answer(b, 'building', 'b-north', 'confirm');
    const audit = await t.db.query(
      `select action from public.audit_log where entity = 'buildings' and entity_id = 'b-north' and action = 'verify'`,
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('works for paths too', async () => {
    await answer(a, 'path_edge', 'e-north-b', 'confirm');
    await answer(b, 'path_edge', 'e-north-b', 'confirm');
    expect((await status('path_edges', 'e-north-b'))?.verification_status).toBe('field_verified');
  });

  it('confirm + "doesn’t exist" -> disputed, with a review item', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    await answer(b, 'place', 'p-north-cafe', 'not_exists');
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('disputed');
    expect(await reviews('p-north-cafe')).toEqual([
      expect.objectContaining({ kind: 'disputed', status: 'open' }),
    ]);
  });

  it('confirm + "move it" -> disputed', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    await answer(b, 'place', 'p-north-cafe', 'move', pt(0.0052, 0.0071));
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('disputed');
  });

  it('"move it" + "doesn’t exist" -> disputed', async () => {
    await answer(a, 'place', 'p-north-cafe', 'move', pt(0.0052, 0.0071));
    await answer(b, 'place', 'p-north-cafe', 'not_exists');
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('disputed');
  });

  it('a third confirmation does not undo a dispute', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    await answer(b, 'place', 'p-north-cafe', 'not_exists');
    await answer(c, 'place', 'p-north-cafe', 'confirm');
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('disputed');
    expect(await reviews('p-north-cafe')).toHaveLength(1); // still one open review item
  });

  it('two agreeing "doesn’t exist" -> review item for the admin; nothing is deleted', async () => {
    await answer(a, 'place', 'p-north-cafe', 'not_exists');
    await answer(b, 'place', 'p-north-cafe', 'not_exists');
    expect(await status('places', 'p-north-cafe')).toMatchObject({
      verification_status: 'unverified',
    });
    expect(await reviews('p-north-cafe')).toEqual([
      expect.objectContaining({ kind: 'missing_reported' }),
    ]);
  });

  it('two agreeing "move it" -> review item with both proposed positions; nothing is moved', async () => {
    const before = await t.db.query(
      `select extensions.st_astext(point) p from public.places where id = 'p-north-cafe'`,
    );
    await answer(a, 'place', 'p-north-cafe', 'move', pt(0.0052, 0.0071));
    await answer(b, 'place', 'p-north-cafe', 'move', pt(0.00521, 0.00711));
    const after = await t.db.query(
      `select extensions.st_astext(point) p from public.places where id = 'p-north-cafe'`,
    );
    expect(after.rows).toEqual(before.rows);
    const [item] = await reviews('p-north-cafe');
    expect(item?.kind).toBe('move_proposed');
    expect((item?.payload.proposed_points as unknown[]).length).toBe(2);
  });

  it('a verified item that gets a conflicting answer becomes disputed', async () => {
    await answer(a, 'place', 'p-north-cafe', 'confirm');
    await answer(b, 'place', 'p-north-cafe', 'confirm');
    await answer(c, 'place', 'p-north-cafe', 'not_exists');
    expect((await status('places', 'p-north-cafe'))?.verification_status).toBe('disputed');
  });

  it('answers about an item that does not exist are refused', async () => {
    await expect(answer(a, 'place', 'p-nope', 'confirm')).rejects.toThrow();
  });
});
