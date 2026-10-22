import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** The design specs page (/kit/specs) renders in every theme, fits a phone, and passes axe. /kit opens the prototype. */
for (const theme of ['light', 'dark', 'sunlight'] as const) {
  test(`design kit (${theme}): renders, fits a phone, no accessibility violations`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/kit/specs?theme=${theme}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Design kit' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Every measured contrast pair passes in this theme.
    await expect(page.locator('tr[data-pass="false"]')).toHaveCount(0);
    await expect(page.locator('tr[data-pass="true"]')).toHaveCount(12);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('/kit now opens the clickable prototype', async ({ page }) => {
  await page.goto('/kit');
  await expect(page).toHaveURL(/\/prototype$/);
  await expect(page.getByRole('button', { name: /OpenStreetMap data/ })).toBeVisible();
});
