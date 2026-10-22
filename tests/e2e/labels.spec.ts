/**
 * Admin label mode and labels on the public map. /api/sb is replaced by a
 * stand-in that behaves like the database (RLS is tested for real in
 * tests/db/labels.test.ts): nothing here touches a real Supabase project.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fakeSupabase, type Fake } from './fake-supabase';

test.describe.configure({ mode: 'default', timeout: 60_000 });

const pack = JSON.parse(readFileSync('public/data/lpu-osm.pack.json', 'utf8')) as {
  buildings: { id: string; osmId: string; name: string }[];
};
// A large unnamed building, so it is easy to tap at the opening zoom.
const target = pack.buildings.find((b) => b.name === 'Unnamed building')!;
const total = pack.buildings.length;

type Box = { left: number; top: number; right: number; bottom: number };
async function tapBuilding(page: Page, id: string, where: 'middle' | 'edge' = 'middle') {
  await page.waitForFunction(
    () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(900); // let the camera settle
  const box = await page.evaluate(
    (bid) =>
      (
        window as unknown as { __campusMap: { buildingScreenBox(id: string): Box } }
      ).__campusMap.buildingScreenBox(bid),
    id,
  );
  // The box includes the 3D roof, so its top is above the ground; the left side
  // halfway down is near a wall on the ground.
  const x = where === 'edge' ? box.left + 2 : (box.left + box.right) / 2;
  const y = (box.top + box.bottom) / 2 + (where === 'edge' ? 0 : (box.bottom - box.top) / 4);
  await page.mouse.click(x, y);
}
async function signIn(page: Page, password = 'right') {
  await page.getByLabel('Email').fill('admin@example.test');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('admin label mode', () => {
  test('is not linked from the public map, and asks to sign in', async ({ page }) => {
    await page.goto('/prototype');
    await expect(page.getByRole('button', { name: /OpenStreetMap data/ })).toBeVisible();
    expect(await page.locator('a[href*="admin"]').count()).toBe(0);
    await page.goto('/admin/label');
    await expect(page.getByRole('heading', { name: 'Sign in to label buildings' })).toBeVisible();
  });

  test('a wrong password says so', async ({ page }) => {
    await fakeSupabase(page, { role: 'admin', buildings: [], entrances: [], writes: [] });
    await page.goto('/admin/label');
    await signIn(page, 'wrong');
    await expect(page.getByRole('alert')).toHaveText('Invalid login credentials');
  });

  test('a signed-in non-admin cannot label', async ({ page }) => {
    const fake: Fake = { role: 'editor', buildings: [], entrances: [], writes: [] };
    await fakeSupabase(page, fake);
    await page.goto('/admin/label');
    await signIn(page);
    await expect(page.getByRole('alert')).toContainText('not an admin');
    await expect(page.getByRole('button', { name: 'Save label' })).toHaveCount(0);
    expect(fake.writes).toEqual([]);
  });

  test('label a building, see progress, mark an entrance, undo', async ({ page }) => {
    const fake: Fake = { role: 'admin', buildings: [], entrances: [], writes: [] };
    await fakeSupabase(page, fake);
    await page.goto('/admin/label');
    await signIn(page);
    await expect(page.getByText(`0 of ${total} buildings labelled`)).toBeVisible();

    await tapBuilding(page, target.id);
    await expect(page.getByRole('heading', { name: 'Building with no name yet' })).toBeVisible();
    await page.getByLabel('Block number').fill('34');
    await page.getByLabel('Nicknames').fill('science block, main block');
    await page.getByRole('button', { name: 'Save label' }).click();
    await expect(page.getByText(`1 of ${total} buildings labelled`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Block 34' })).toBeVisible();
    const save = fake.writes.find(
      (w) => w.method === 'POST' && w.path.startsWith('rest/v1/building_labels'),
    );
    // No status or source: the database sets them (and only to "approximate", "from memory").
    expect(save?.body).toEqual({
      osm_id: target.osmId,
      block_no: '34',
      name: null,
      category: 'academic',
      aliases: ['science block', 'main block'],
    });

    // Mark an entrance on the building's edge.
    await page.getByRole('button', { name: 'Mark entrances' }).click();
    await tapBuilding(page, target.id, 'edge');
    await expect(page.getByText('Entrances (1)')).toBeVisible();

    // Undo removes the entrance, then the label.
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText('Entrances (0)')).toBeVisible();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByText(`0 of ${total} buildings labelled`)).toBeVisible();
  });
});

test.describe('labels on the public map', () => {
  test('a labelled block is found by search and shown as approximate, from memory', async ({
    page,
  }) => {
    await fakeSupabase(page, {
      role: 'admin',
      buildings: [
        {
          osmId: target.osmId,
          blockNo: '34',
          name: null,
          category: 'academic',
          aliases: ['science block'],
          status: 'approximate',
          source: 'admin_memory',
          updatedAt: '2026-10-22T10:00:00Z',
        },
      ],
      entrances: [],
      writes: [],
    });
    await page.goto('/prototype');
    await page.getByRole('button', { name: 'Block, room or place' }).click();
    await page.getByRole('searchbox').fill('34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Block 34' })).toBeVisible();
    const sheet = page.locator('section[role="region"]');
    await expect(sheet.getByText('Approximate').first()).toBeVisible();
    await page.getByRole('button', { name: 'Show less' }).press('ArrowUp');
    await expect(sheet).toContainText('Added by an admin from memory');
  });

  test('without labels, searching a number says the map has no block numbers yet', async ({
    page,
  }) => {
    await page.goto('/prototype');
    await page.getByRole('button', { name: 'Block, room or place' }).click();
    await expect(page.getByRole('region', { name: 'Try' })).not.toContainText('34');
    await page.getByRole('searchbox').fill('34');
    await expect(
      page.getByText(/This map has no block numbers yet\. They're being added\./),
    ).toBeVisible();
  });
});
