/**
 * Phone-size screenshots of the design kit in each theme, for review.
 *   npm run kit:shots              (against a local production build)
 *   KIT_URL=https://<preview>.pages.dev npm run kit:shots
 * Writes docs/design/kit-<theme>.png (full page) and kit-<theme>-map.png (the map demo).
 */
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.env.KIT_URL ?? 'http://localhost:4173';
mkdirSync('docs/design', { recursive: true });
const browser = await chromium.launch();
for (const theme of ['light', 'dark', 'sunlight'] as const) {
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    colorScheme: theme === 'dark' ? 'dark' : 'light',
  });
  const page = await context.newPage();
  await page.goto(`${base}/kit?theme=${theme}`);
  await page.getByRole('heading', { level: 1, name: 'Design kit' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `docs/design/kit-${theme}.png`, fullPage: true });
  const map = page.getByRole('region', { name: 'Place details' }).locator('xpath=../..');
  await map.scrollIntoViewIfNeeded();
  await map.screenshot({ path: `docs/design/kit-${theme}-map.png` });
  console.log(`docs/design/kit-${theme}.png`);
  await context.close();
}
await browser.close();
