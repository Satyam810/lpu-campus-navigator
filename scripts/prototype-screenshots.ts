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

async function openPage(theme: 'light' | 'dark' | 'sunlight') {
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    colorScheme: theme === 'dark' ? 'dark' : 'light',
    reducedMotion: 'reduce', // still frames: no camera flights mid-shot
  });
  const page = await context.newPage();
  await page.goto(`${base}/prototype?theme=${theme}`);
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
  const { page, context } = await openPage('light');
  await shot(page, 'light-home');
  await searchAndOpen(page, '34', /^Block 34/);
  await shot(page, 'light-half');
  await context.close();
}
{
  const { page, context } = await openPage('dark');
  await searchAndOpen(page, '34', /^Block 34/);
  await page.getByRole('button', { name: /^East entrance/ }).click();
  await page.waitForTimeout(1200);
  await shot(page, 'dark-route');
  await context.close();
}
{
  const { page, context } = await openPage('sunlight');
  await searchAndOpen(page, '34-201', /Room 34-201/);
  await page.getByRole('button', { name: 'Show less' }).press('ArrowUp');
  await page.waitForTimeout(900);
  await shot(page, 'sunlight-full');
  await context.close();
}
await browser.close();
