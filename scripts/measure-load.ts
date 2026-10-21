/**
 * Time-to-interactive of /prototype on a throttled phone-like profile:
 * Chrome DevTools "Fast 3G" (562.5 ms latency, 1.44 Mbps down, 675 kbps up)
 * plus 4x CPU slowdown, cold cache, Pixel 7 viewport. Median of RUNS runs.
 *   MEASURE_URL=https://<preview>.pages.dev npm run measure:load
 *   PROFILE=fast4g … (the spec's budget profile)
 * Cold cache: a fresh browser profile per run (the HTTP cache works but starts empty).
 * Reports when search can be tapped, when the quick map is drawn and tappable,
 * when the full 3D map is usable (drawn and accepting gestures), and what was downloaded, largest first.
 */
import { chromium, devices } from '@playwright/test';

const base = process.env.MEASURE_URL ?? 'http://localhost:4173';
const RUNS = Number(process.env.RUNS ?? 3);
/** DevTools presets: Fast 3G (the request), Fast 4G (the spec's budget, §12). */
const PROFILES = {
  fast3g: { latency: 562.5, down: (1.6 * 1_000_000 * 0.9) / 8, up: (750 * 1000 * 0.9) / 8 },
  fast4g: { latency: 165, down: (9 * 1_000_000 * 0.9) / 8, up: (1.5 * 1_000_000 * 0.9) / 8 },
} as const;
const PROFILE = (process.env.PROFILE ?? 'fast3g') as keyof typeof PROFILES;
const net = PROFILES[PROFILE];
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Run {
  searchMs: number;
  mapMs: number;
  quickMs: number;
  marks: Record<string, number>;
  longTasks: { start: number; ms: number }[];
  resources: { name: string; kb: number; endMs: number }[];
}

async function once(): Promise<Run> {
  const context = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: net.latency,
    downloadThroughput: net.down,
    uploadThroughput: net.up,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    const w = window as unknown as { __long: { start: number; ms: number }[] };
    w.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        w.__long.push({ start: Math.round(e.startTime), ms: Math.round(e.duration) });
    }).observe({ type: 'longtask', buffered: true });
  });
  const t0 = Date.now();
  await page.goto(`${base}/prototype`, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'Block, room or place' }).waitFor({ timeout: 60_000 });
  const searchMs = Date.now() - t0;
  // A tappable campus map: the quick map, or the full map if it comes first
  // (older builds have no quick map).
  await page.waitForFunction(
    () =>
      !!document.querySelector('[data-ready]') ||
      !!(window as unknown as { __campusMap?: unknown }).__campusMap,
    null,
    { timeout: 120_000, polling: 50 },
  );
  const quickMs = Date.now() - t0;
  await page.waitForFunction(
    () => !!(window as unknown as { __campusMap?: unknown }).__campusMap,
    null,
    {
      timeout: 120_000,
      polling: 50,
    },
  );
  const mapMs = Date.now() - t0;
  const marks = await page.evaluate(() =>
    Object.fromEntries(
      performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]),
    ),
  );
  const longTasks = await page.evaluate(
    () => (window as unknown as { __long: { start: number; ms: number }[] }).__long,
  );
  const resources = await page.evaluate(() =>
    (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((r) => ({
      name: r.name.replace(location.origin, ''),
      kb: Math.round(r.transferSize / 1024),
      endMs: Math.round(r.responseEnd),
    })),
  );
  await context.close();
  return { searchMs, quickMs, mapMs, marks, longTasks, resources };
}

const runs: Run[] = [];
for (let i = 0; i < RUNS; i++) runs.push(await once());
await browser.close();

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
console.log(
  `URL: ${base}/prototype  (${PROFILE === 'fast3g' ? 'Fast 3G' : 'Fast 4G'} + 4x CPU, cold cache, ${RUNS} runs)`,
);
console.log(
  `search usable: median ${median(runs.map((r) => r.searchMs))} ms  [${runs.map((r) => r.searchMs).join(', ')}]`,
);
console.log(
  `campus map tappable: median ${median(runs.map((r) => r.quickMs))} ms  [${runs.map((r) => r.quickMs).join(', ')}]`,
);
console.log(
  `full 3D map usable: median ${median(runs.map((r) => r.mapMs))} ms  [${runs.map((r) => r.mapMs).join(', ')}]`,
);
const last = runs.at(-1);
if (last) {
  console.log(`marks (ms since navigation, last run): ${JSON.stringify(last.marks)}`);
  console.log(
    `main-thread tasks over 200 ms (last run): ${last.longTasks
      .filter((t) => t.ms > 200)
      .map((t) => `${t.ms} ms at ${t.start}`)
      .join(', ')}`,
  );
  const total = last.resources.reduce((s, r) => s + r.kb, 0);
  console.log(`downloaded: ${total} KB in ${last.resources.length} files (last run)`);
  for (const r of [...last.resources].sort((a, b) => b.kb - a.kb).slice(0, 10))
    console.log(
      `  ${String(r.kb).padStart(5)} KB  done at ${String(r.endMs).padStart(5)} ms  ${r.name.slice(0, 90)}`,
    );
}
