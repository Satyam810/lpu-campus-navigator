import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Only meaningful on Cloudflare: the local preview server ignores public/_headers.
test.skip(!process.env.E2E_BASE_URL, 'set E2E_BASE_URL to check a deployed site');

test.describe('deployed response headers', () => {
  test('home page sends the security and privacy headers', async ({ request }) => {
    const res = await request.get('/');
    expect(res.ok()).toBe(true);
    const h = res.headers();
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['permissions-policy']).toContain('geolocation=(self)');
    expect(h['cache-control'] ?? '').not.toContain('immutable');
  });

  test('built assets are cached as immutable', async ({ page, request }) => {
    await page.goto('/');
    const src = await page.locator('script[type="module"]').first().getAttribute('src');
    expect(src).toMatch(/^\/assets\//);
    const res = await request.get(src ?? '');
    expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  });
});

test.describe('deployed routing (real 404s for data, app for app routes)', () => {
  for (const path of [
    '/packs/pack-manifest.json',
    '/packs/campus-pack-v999.json.gz',
    '/tiles/campus-v999.pmtiles',
    '/assets/missing-chunk-abc123.js',
  ]) {
    test(`missing data file ${path} is a real 404`, async ({ request }) => {
      const res = await request.get(path);
      expect(res.status()).toBe(404);
      expect(await res.text()).not.toContain('id="root"');
    });
  }

  test('QR route /q/:code serves the app', async ({ page }) => {
    const res = await page.goto('/q/TEST1');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('LPU Campus Navigator');
  });

  test('an unknown page is a friendly 404 with a way back', async ({ page }) => {
    const res = await page.goto('/no-such-page');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(page.getByRole('link', { name: 'Open the campus map' })).toHaveAttribute(
      'href',
      '/',
    );
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });
});
