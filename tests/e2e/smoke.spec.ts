import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('smoke (mobile)', () => {
  test('opens with the app name and the trust disclaimer, without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('LPU Campus Navigator');
    await expect(page.getByRole('note', { name: 'About this app' })).toContainText(
      'not an official LPU service',
    );
    expect(errors).toEqual([]);
  });

  test('only talks to its own origin (fonts and assets are self-hosted)', async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error('baseURL is not configured');
    const ownOrigin = new URL(baseURL).origin;
    const foreign: string[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).origin !== ownOrigin) foreign.push(r.url());
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(foreign).toEqual([]);
  });

  test('fits a phone screen with no sideways scrolling', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('has no detectable accessibility violations', async ({ page }) => {
    await page.goto('/');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  test('uses the English language tag', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});
