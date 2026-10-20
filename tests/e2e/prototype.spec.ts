/**
 * The clickable prototype, clicked through on a phone viewport:
 * search → result → camera flies there → sheet drag (peek / half / full, flick,
 * tap) → pick a way in → route preview. Also: privacy (own origin only),
 * accessibility, reduced motion, and a frame-time check under CPU throttling.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The map draws with software WebGL in CI: run these one after another, not in parallel.
test.describe.configure({ mode: 'default', timeout: 60_000 });

type Camera = { center: [number, number]; zoom: number; pitch: number };
const camera = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __campusMap: { camera(): Camera } }).__campusMap.camera(),
  );

async function openPrototype(page: Page, query = '') {
  await page.goto(`/prototype${query}`);
  await expect(page.getByRole('button', { name: /Sample data/ })).toBeVisible();
  await page.waitForFunction(
    () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
    null,
    {
      timeout: 30_000,
    },
  );
}

async function searchFor(page: Page, text: string) {
  await page.getByRole('button', { name: 'Block, room or place' }).click();
  const box = page.getByRole('searchbox', { name: 'Search blocks, rooms and places' });
  await expect(box).toBeFocused();
  await box.fill(text);
  return box;
}

const sheet = (page: Page) => page.locator('section[role="region"]').first();

/** Drags the sheet's top edge by `dy` px (negative = up) in small steps. */
async function dragSheet(page: Page, dy: number, steps = 12, stepMs = 16) {
  const handle = page.getByRole('button', { name: /Show (more|less)/ });
  const box = await handle.boundingBox();
  if (!box) throw new Error('no handle');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x, y + (dy * i) / steps);
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  await page.mouse.up();
}

/**
 * A real flick: pointer events sent inside the page 8 ms apart (like a finger
 * at 120 Hz). Driving the mouse from the test is too slow for this under
 * software rendering, and a slow release is correctly not a flick.
 */
async function flickSheet(page: Page, dy: number) {
  await page.evaluate((dy) => {
    const handle = [...document.querySelectorAll('button')].find((b) =>
      /Show (more|less)/.test(b.getAttribute('aria-label') ?? ''),
    );
    if (!handle) throw new Error('no handle');
    const r = handle.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const send = (type: string, cy: number) =>
      handle.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: x,
          clientY: cy,
          pointerId: 7,
          button: 0,
          isPrimary: true,
        }),
      );
    // Busy-wait so each gap is exactly 8 ms (timers drift under software rendering).
    const pause = (ms: number) => {
      const until = performance.now() + ms;
      while (performance.now() < until) {
        /* wait */
      }
    };
    send('pointerdown', y);
    for (let i = 1; i <= 5; i++) {
      pause(8);
      send('pointermove', y + (dy * i) / 5);
    }
    send('pointerup', y + dy);
  }, dy);
}

test.describe('prototype (mobile)', () => {
  test('home: sample data label, chips, live map, no errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openPrototype(page);
    await expect(page.getByRole('group', { name: 'Show on the map' })).toBeVisible();
    for (const chip of ['Blocks', 'Food', 'Hostels', 'Gates', 'Offices'])
      await expect(page.getByRole('button', { name: chip })).toBeVisible();
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
    await page.getByRole('button', { name: /Sample data/ }).click();
    await expect(page.getByText('Made-up campus for trying the app. Not LPU.')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('search: focuses, offers suggestions, and answers 34, 34-201 and library as you type', async ({
    page,
  }) => {
    await openPrototype(page);
    const box = await searchFor(page, '');
    await expect(page.getByRole('region', { name: 'Try' })).toBeVisible();
    await box.fill('34');
    await expect(page.getByRole('button', { name: /^Block 34/ }).first()).toBeVisible();
    await box.fill('34-201');
    await expect(page.getByRole('button', { name: /Room 34-201/ })).toContainText('floor 2');
    await box.fill('library');
    await expect(page.getByRole('button', { name: /Central Library/ })).toBeVisible();
    await box.fill('zzqx');
    await expect(page.getByText(/Nothing found for “zzqx”/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('');
  });

  test('result → camera flies there → sheet at half with the place card; chips step aside', async ({
    page,
  }) => {
    await openPrototype(page);
    const before = await camera(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
    await expect(page.getByRole('heading', { name: 'Block 34', level: 1 })).toBeVisible();
    await expect(page.locator('[data-place="open"]')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Show on the map' })).toHaveCSS('opacity', '0');
    await expect
      .poll(async () => (await camera(page)).zoom, { timeout: 5000 })
      .toBeGreaterThan(before.zoom + 0.5);
    // Peek shows only the essentials; the ways in are below it.
    await expect(page.getByRole('button', { name: 'Directions' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Main entrance/ })).toBeVisible();
  });

  test('sheet: drag up to full, flick down one step, tap the handle, arrow keys', async ({
    page,
  }) => {
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
    await page.waitForTimeout(400);

    await dragSheet(page, -320); // slow drag up: lands on the nearest height
    await expect(sheet(page)).toHaveAttribute('data-snap', 'full');
    await expect(page.getByRole('button', { name: 'Report a problem' })).toBeVisible();

    await page.waitForTimeout(400);
    await flickSheet(page, 110); // fast flick down: one step (by distance alone it would stay at full)
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');

    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Show less' }).click(); // tap to collapse
    await expect(sheet(page)).toHaveAttribute('data-snap', 'peek');
    await page.getByRole('button', { name: 'Show more' }).press('ArrowUp');
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
  });

  test('pick a way in → route preview ends there; Directions uses the shortest way in', async ({
    page,
  }) => {
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await page.getByRole('button', { name: /^East entrance/ }).click();
    const route = page.getByRole('region', { name: 'Route preview' });
    await expect(route).toContainText('Ends at Block 34 east entrance');
    await expect(route).toContainText(/\d+ min/);
    await expect(route).toContainText(/\d+ m walk/);
    await expect(route).toContainText("haven't been checked"); // part of this route is dashed
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Directions' }).click();
    await expect(route).toContainText('Ends at Block 34 main entrance');
  });

  test('chips: Gates lists the sample gates; a gate opens a card without directions', async ({
    page,
  }) => {
    await openPrototype(page);
    await page.getByRole('button', { name: 'Gates' }).click();
    await page.getByRole('button', { name: /Sample Gate 1/ }).click();
    await expect(page.getByRole('heading', { name: 'Sample Gate 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Directions' })).toHaveCount(0);
  });

  test('privacy: every request stays on our own origin (no tile, font or tracking calls)', async ({
    page,
    baseURL,
  }) => {
    const own = new URL(baseURL ?? 'http://localhost').origin;
    const foreign: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== own) foreign.push(r.url());
    });
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Directions' }).click();
    await page.waitForLoadState('networkidle');
    expect(foreign).toEqual([]);
  });

  for (const theme of ['light', 'dark', 'sunlight'] as const) {
    test(`accessibility (${theme}): home, search and place card pass axe; nothing scrolls sideways`, async ({
      page,
    }) => {
      await openPrototype(page, `?theme=${theme}`);
      const check = async () => {
        const r = await new AxeBuilder({ page }).exclude('.maplibregl-canvas').analyze();
        expect(
          r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
        ).toEqual([]);
      };
      await check();
      await searchFor(page, '34');
      await check();
      await page
        .getByRole('button', { name: /^Block 34/ })
        .first()
        .click();
      await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
      await page.waitForTimeout(500);
      await check();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
    });
  }

  test('every tap target is at least 44 px', async ({ page }) => {
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await page.waitForTimeout(500);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, a, input')]
        .filter(
          (el) => (el as HTMLElement).offsetParent !== null && !el.closest('.maplibregl-marker'),
        )
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.height < 44 || r.width < 44))
        .map(
          ({ el, r }) =>
            `${el.getAttribute('aria-label') ?? el.textContent?.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`,
        ),
    );
    expect(small).toEqual([]);
  });
});

test.describe('prototype: reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('camera jumps instead of flying, and the sheet settles at once', async ({ page }) => {
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await page.waitForTimeout(60);
    expect((await camera(page)).zoom).toBeGreaterThan(17);
  });
});

test.describe('prototype: smoothness under 4× CPU throttling', () => {
  test('sheet drag keeps frames near 60 fps', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'CPU throttling needs Chromium');
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await page.waitForTimeout(1500); // let the camera flight finish
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number[] };
      w.__frames = [];
      let last = performance.now();
      const tick = (t: number) => {
        w.__frames.push(t - last);
        last = t;
        if (w.__frames.length < 400) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await dragSheet(page, -300, 30, 16);
    await page.waitForTimeout(600); // spring settle
    const frames = await page.evaluate(() =>
      (window as unknown as { __frames: number[] }).__frames.slice(2),
    );
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const sorted = [...frames].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    info.annotations.push({
      type: 'frames',
      description: `n=${frames.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms`,
    });
    console.log(
      `sheet drag @4x CPU: frames=${frames.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms`,
    );
    expect(p50).toBeLessThan(20); // ~60 fps median (16.7 ms), allowing timer jitter
  });
});
