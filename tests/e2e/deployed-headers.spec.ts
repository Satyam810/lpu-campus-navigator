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
