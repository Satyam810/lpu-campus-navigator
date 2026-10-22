/**
 * Phone-size screenshots of admin label mode and of a label on the public map,
 * clicked through for real against a stand-in for /api/sb (no real Supabase).
 *   npm run labels:shots                      (local build on :4173)
 * Writes docs/design/labels-*.png.
 */
import { chromium, devices, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fakeSupabase, type Fake } from '../tests/e2e/fake-supabase';

const base = process.env.PROTO_URL ?? 'http://localhost:4173';
mkdirSync('docs/design', { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const pack = JSON.parse(readFileSync('public/data/lpu-osm.pack.json', 'utf8')) as {
  buildings: { id: string; osmId: string; name: string }[];
};
const target = pack.buildings.find((b) => b.name === 'Unnamed building');
if (!target) throw new Error('no unnamed building in the pack');

type Box = { left: number; top: number; right: number; bottom: number };
type MapHandle = { __campusMap?: { buildingScreenBox(id: string): Box } };

async function newPage(fake: Fake) {
  const context = await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' });
  const page = await context.newPage();
  await fakeSupabase(page, fake);
  return { page, context };
}
async function waitForMap(page: Page) {
  await page.waitForFunction(() => !!(window as unknown as MapHandle).__campusMap, null, {
    timeout: 30_000,
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
}
async function tap(page: Page, id: string, where: 'middle' | 'edge') {
  await page.waitForTimeout(900);
  const box = await page.evaluate(
    (bid) => (window as unknown as MapHandle).__campusMap?.buildingScreenBox(bid),
    id,
  );
  if (!box) throw new Error('map not ready');
  const x = where === 'edge' ? box.left + 2 : (box.left + box.right) / 2;
  const y = (box.top + box.bottom) / 2 + (where === 'edge' ? 0 : (box.bottom - box.top) / 4);
  await page.mouse.click(x, y);
}
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: `docs/design/labels-${name}.png` });
  console.log(`docs/design/labels-${name}.png`);
};

{
  const fake: Fake = { role: 'admin', buildings: [], entrances: [], writes: [] };
  const { page, context } = await newPage(fake);
  await page.goto(`${base}/admin/label`);
  await page.getByRole('heading', { name: 'Sign in to label buildings' }).waitFor();
  await shot(page, 'sign-in');

  await page.getByLabel('Email').fill('admin@example.test');
  await page.getByLabel('Password').fill('right');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await waitForMap(page);
  await tap(page, target.id, 'middle');
  await page.getByLabel('Block number').fill('34');
  await page.getByLabel('Nicknames').fill('science block');
  await page.waitForTimeout(600);
  await shot(page, 'form');

  await page.getByRole('button', { name: 'Save label' }).click();
  await page.getByText('Saved as approximate.').waitFor();
  await page.getByRole('button', { name: 'Mark entrances' }).click();
  await tap(page, target.id, 'edge');
  await page.getByText('Entrances (1)').waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'saved-progress');
  await context.close();

  // The same label on the public map: search finds block 34, shown as approximate.
  const pub = await newPage(fake);
  await pub.page.goto(`${base}/prototype`);
  await waitForMap(pub.page);
  await pub.page.getByRole('button', { name: 'Block, room or place' }).click();
  await pub.page.getByRole('searchbox').fill('34');
  await pub.page.waitForTimeout(400);
  await shot(pub.page, 'public-search');
  await pub.page
    .getByRole('button', { name: /^Block 34/ })
    .first()
    .click();
  await pub.page.waitForTimeout(1200);
  await pub.page.getByRole('button', { name: 'Show less' }).press('ArrowUp');
  await pub.page.waitForTimeout(800);
  await shot(pub.page, 'public-card');
  await pub.context.close();
}
await browser.close();
