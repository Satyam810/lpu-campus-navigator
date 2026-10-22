/**
 * The clickable prototype, clicked through on a phone viewport:
 * search → result → camera flies there → sheet drag (peek / half / full, flick,
 * tap) → pick a way in → route preview. Also: privacy (own origin only),
 * accessibility, reduced motion, and a frame-time check under CPU throttling.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { namelessButtons } from './a11y-helpers';

// The map draws with software WebGL in CI: run these one after another, not in parallel.
test.describe.configure({ mode: 'default', timeout: 60_000 });

type Camera = { center: [number, number]; zoom: number; pitch: number };
const camera = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __campusMap: { camera(): Camera } }).__campusMap.camera(),
  );

async function openPrototype(page: Page, query = '') {
  // These tests use the made-up sample campus (?data=sample); the real LPU map has its own tests.
  const params = new URLSearchParams(query.replace(/^\?/, ''));
  params.set('data', 'sample');
  await page.goto(`/prototype?${params}`);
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
    // Closer than the campus overview (how close depends on the building's size).
    await expect
      .poll(async () => (await camera(page)).zoom, { timeout: 5000 })
      .toBeGreaterThan(before.zoom + 0.2);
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

  test('a room search opens a ROOM card; a block search keeps the block card', async ({ page }) => {
    await openPrototype(page);
    await searchFor(page, '34-201');
    await page.getByRole('button', { name: /Room 34-201/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Room 34-201' })).toBeVisible();
    await expect(page.getByText('Floor 2 · Block 34', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Main entrance/ })).toBeVisible();
    await expect(sheet(page)).toContainText('Room 34-201 is on floor 2');
    await page.getByRole('button', { name: 'Close' }).click();
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Block 34' })).toBeVisible();
  });

  test('camera: the whole building, roof included, sits between the search bar and the sheet', async ({
    page,
  }) => {
    await openPrototype(page);
    await searchFor(page, '34');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
    const visible = async () => {
      const bar = await page.getByRole('button', { name: 'Block, room or place' }).boundingBox();
      const sheetTop = await sheet(page).evaluate((el) => el.getBoundingClientRect().top);
      const box = await page.evaluate(() =>
        (
          window as unknown as {
            __campusMap: {
              buildingScreenBox(id: string): {
                left: number;
                top: number;
                right: number;
                bottom: number;
              };
            };
          }
        ).__campusMap.buildingScreenBox('b-34'),
      );
      const width = page.viewportSize()?.width ?? 0;
      return (
        !!bar &&
        box.top >= bar.y + bar.height &&
        box.bottom <= sheetTop &&
        box.left >= 0 &&
        box.right <= width &&
        box.bottom - box.top > 60 // and big enough to read, not a speck
      );
    };
    await expect.poll(visible, { timeout: 8000 }).toBe(true);

    // Route preview: the start point is in view too, above the sheet.
    await page.getByRole('button', { name: 'Directions' }).click();
    await expect(page.getByRole('region', { name: 'Route preview' })).toBeVisible();
    const startVisible = async () => {
      const sheetTop = await sheet(page).evaluate((el) => el.getBoundingClientRect().top);
      const p = await page.evaluate(() =>
        (
          window as unknown as {
            __campusMap: { startScreenBox(): { left: number; top: number } };
          }
        ).__campusMap.startScreenBox(),
      );
      const width = page.viewportSize()?.width ?? 0;
      return p.top > 70 && p.top < sheetTop && p.left > 0 && p.left < width;
    };
    await expect.poll(startVisible, { timeout: 8000 }).toBe(true);
  });

  test('Blocks chip lists every block in number order and says it is showing Blocks', async ({
    page,
  }) => {
    await openPrototype(page);
    await page.getByRole('button', { name: 'Blocks' }).click();
    const list = page.getByRole('list', { name: 'Showing: Blocks' });
    await expect(list).toBeVisible();
    const names = await list
      .getByRole('button')
      .evaluateAll((els) =>
        els.map((e) => e.querySelector('[class^="_title_"]')?.textContent?.trim()),
      );
    expect(names).toEqual([
      'Block 30',
      'Block 31, Administration',
      'Block 32',
      'Block 33',
      'Block 34',
      'Block 35',
      'Block 36',
      'Block 37',
      'Block 38',
      'Boys Hostel 2',
    ]);
    await page.getByRole('button', { name: 'Remove filter: Blocks' }).click();
    await expect(list).toHaveCount(0);
    await expect(page.getByRole('searchbox')).toBeFocused();
  });

  test('every button has a name screen readers can say, on every screen', async ({ page }) => {
    const found: string[] = [];
    const check = async (where: string) => {
      for (const b of await namelessButtons(page)) found.push(`${where}: ${b}`);
    };
    await openPrototype(page);
    await check('home');
    await page.getByRole('button', { name: /Sample data/ }).click();
    await check('sample data panel');
    await page.getByRole('button', { name: /Sample data/ }).click();
    await page.getByRole('button', { name: 'Blocks' }).click();
    await check('blocks list');
    await page.getByRole('button', { name: /^Close search/ }).click();
    await searchFor(page, '34');
    await check('search results');
    await page
      .getByRole('button', { name: /^Block 34/ })
      .first()
      .click();
    await expect(sheet(page)).toHaveAttribute('data-snap', 'half');
    await check('place card');
    await page.getByRole('button', { name: 'Show less' }).press('ArrowUp');
    await check('place card, full');
    await page.getByRole('button', { name: /^East entrance/ }).click();
    await check('route preview');
    expect(found).toEqual([]);
  });

  test('the map always fills the screen: after load, theme change and rotation', async ({
    page,
  }) => {
    await openPrototype(page);
    const gap = () =>
      page.evaluate(() => {
        const c = document.querySelector('canvas.maplibregl-canvas');
        if (!c) return 'no canvas';
        const r = c.getBoundingClientRect();
        const w = window.innerWidth;
        const h = window.innerHeight;
        const off = Math.max(
          Math.abs(r.left),
          Math.abs(r.top),
          Math.abs(r.right - w),
          Math.abs(r.bottom - h),
        );
        // The drawing buffer must match too, or the browser stretches a stale frame.
        const buf = Math.abs((c as HTMLCanvasElement).width / devicePixelRatio - r.width);
        return off <= 1 && buf <= 2
          ? 'ok'
          : `canvas ${JSON.stringify(r)} vs ${w}×${h}, buffer off by ${buf}`;
      });
    await expect.poll(gap).toBe('ok');
    await page.getByRole('button', { name: /Sample data/ }).click();
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect.poll(gap).toBe('ok');
    const size = page.viewportSize() ?? { width: 412, height: 839 };
    await page.setViewportSize({ width: size.height, height: size.width }); // rotate to landscape
    await expect.poll(gap).toBe('ok');
    await page.setViewportSize(size); // and back
    await expect.poll(gap).toBe('ok');
  });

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

test.describe('prototype: quick map', () => {
  test('without the full map (blocked here), the quick map shows the campus and blocks can be tapped', async ({
    page,
  }) => {
    await page.route('**/assets/vendor/maplibre-*/**', (r) => r.abort());
    await page.goto('/prototype?data=sample');
    const quick = page.locator('[data-ready]');
    await expect(quick).toBeVisible();
    await expect(page.getByRole('status')).toBeVisible(); // says the 3D map is not there (yet)
    // Tap block 34's plate on the quick map.
    await quick.locator('g[data-certainty]', { hasText: /^34$/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Block 34' })).toBeVisible();
    // Search works too.
    await page.getByRole('button', { name: 'Close' }).click();
    await searchFor(page, 'library');
    await expect(page.getByRole('button', { name: /Central Library/ })).toBeVisible();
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
    expect((await camera(page)).zoom).toBeGreaterThan(16.6); // already there: no flight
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

test.describe('prototype: the real LPU campus (OpenStreetMap)', () => {
  test.describe.configure({ mode: 'default', timeout: 60_000 });

  test('shows LPU from OpenStreetMap, credited, everything approximate, nothing invented', async ({
    page,
  }) => {
    await page.goto('/prototype');
    await expect(page.getByRole('button', { name: /OpenStreetMap data/ })).toBeVisible();
    await expect(page.getByText('Map data © OpenStreetMap contributors')).toBeVisible();
    await page.waitForFunction(
      () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
      null,
      {
        timeout: 30_000,
      },
    );

    // A building OSM has a name for: approximate, sourced, no directions (no entrances, no location).
    await searchFor(page, 'Lovely Institute of Technology');
    await page
      .getByRole('button', { name: /Lovely Institute of Technology/ })
      .first()
      .click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lovely Institute of Technology' }),
    ).toBeVisible();
    await expect(sheet(page).getByText('Approximate').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Directions' })).toHaveCount(0);
    await expect(sheet(page)).toContainText('No entrance visitors can use is known yet.');
    await page.getByRole('button', { name: 'Show less' }).press('ArrowUp');
    await expect(sheet(page)).toContainText(/From OpenStreetMap \(way\/\d+\)/);
  });

  test('no invented blocks: the Blocks list says there are none, unnamed buildings are not searchable', async ({
    page,
  }) => {
    await page.goto('/prototype');
    await page.getByRole('button', { name: 'Blocks' }).click();
    await expect(page.getByText('No blocks in this map yet.')).toBeVisible();
    await page.getByRole('searchbox').fill('Unnamed');
    await expect(page.getByRole('button', { name: /Unnamed building/ })).toHaveCount(0);
  });

  test('every request stays on our own origin', async ({ page, baseURL }) => {
    const own = new URL(baseURL ?? 'http://localhost').origin;
    const foreign: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (!['blob:', 'data:'].includes(u.protocol) && u.origin !== own) foreign.push(r.url());
    });
    await page.goto('/prototype');
    await page.waitForFunction(
      () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
      null,
      {
        timeout: 30_000,
      },
    );
    expect(foreign).toEqual([]);
  });
});
