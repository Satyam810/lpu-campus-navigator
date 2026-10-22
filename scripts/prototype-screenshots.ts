/**
 * Phone-size screenshots of the clickable prototype, made by clicking through
 * the real flow (search → result → place card → directions).
 *   npm run proto:shots                       (local build on :4173)
 *   PROTO_URL=https://<preview>.pages.dev npm run proto:shots
 * Writes docs/design/prototype-*.png.
 */
import { chromium, devices, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.env.PROTO_URL ?? 'http://localhost:4173';
mkdirSync('docs/design', { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openPage(
  theme: 'light' | 'dark' | 'sunlight',
  opts: { blockFullMap?: boolean; data?: 'lpu' | 'sample' } = {},
) {
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    colorScheme: theme === 'dark' ? 'dark' : 'light',
    reducedMotion: 'reduce', // still frames: no camera flights mid-shot
  });
  const page = await context.newPage();
  if (opts.blockFullMap) await page.route('**/assets/vendor/maplibre-*/**', (r) => r.abort());
  await page.goto(`${base}/prototype?theme=${theme}${opts.data === 'lpu' ? '' : '&data=sample'}`);
  if (opts.blockFullMap) {
    await page.locator('[data-ready]').waitFor();
    await page.waitForTimeout(500);
    return { page, context };
  }
  await page.waitForFunction(
    () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  return { page, context };
}

async function searchAndOpen(page: Page, query: string, result: RegExp) {
  await page.getByRole('button', { name: 'Block, room or place' }).click();
  await page.getByRole('searchbox').fill(query);
  await page.getByRole('button', { name: result }).first().click();
  await page.waitForTimeout(1200);
}

const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: `docs/design/prototype-${name}.png` });
  console.log(`docs/design/prototype-${name}.png`);
};

{
  // Room card for 34-201.
  const { page, context } = await openPage('light');
  await searchAndOpen(page, '34-201', /Room 34-201/);
  await shot(page, 'room-card');
  await context.close();
}
{
  // Camera after picking a block.
  const { page, context } = await openPage('light');
  await searchAndOpen(page, '34', /^Block 34/);
  await shot(page, 'camera-block');
  await context.close();
}
{
  // Blocks list.
  const { page, context } = await openPage('light');
  await page.getByRole('button', { name: 'Blocks' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'blocks-list');
  await context.close();
}
{
  // Route preview in dark.
  const { page, context } = await openPage('dark');
  await searchAndOpen(page, '34', /^Block 34/);
  await page.getByRole('button', { name: 'Directions' }).click();
  await page.waitForTimeout(1200);
  await shot(page, 'dark-route');
  await context.close();
}
{
  // The quick map (full map blocked) next to the full map's opening view.
  const { page, context } = await openPage('light', { blockFullMap: true });
  await shot(page, 'quick-map');
  await context.close();
  const full = await openPage('light');
  await shot(full.page, 'full-map-opening');
  await full.context.close();
}
// ---------- the real LPU campus (OpenStreetMap) ----------
for (const theme of ['light', 'dark'] as const) {
  const { page, context } = await openPage(theme, { data: 'lpu' });
  await shot(page, `lpu-home-${theme}`);
  await context.close();
}
{
  const { page, context } = await openPage('light', { data: 'lpu' });
  await searchAndOpen(page, 'Lovely Institute of Technology', /Lovely Institute of Technology/);
  await shot(page, 'lpu-building');
  await context.close();
}
{
  // Closer: the middle of campus at street level.
  const { page, context } = await openPage('light', { data: 'lpu' });
  const box = page.viewportSize();
  if (box) {
    for (let i = 0; i < 2; i++) await page.mouse.dblclick(box.width / 2, box.height * 0.55);
  }
  await page.waitForTimeout(1500);
  await shot(page, 'lpu-closer');
  await context.close();
}
{
  const { page, context } = await openPage('light', { data: 'lpu' });
  await page.getByRole('button', { name: 'Blocks' }).click();
  await page.waitForTimeout(300);
  await shot(page, 'lpu-blocks');
  await context.close();
}
await browser.close();
