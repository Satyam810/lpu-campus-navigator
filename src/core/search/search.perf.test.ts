import { describe, expect, it } from 'vitest';
import { gridCampus } from '../../../tests/fixtures/campus/grid-campus';
import { createSearchIndex } from './search';

const pack = gridCampus({ buildings: 500, places: 1500 });

describe('search speed on a large campus (spec §12: < 50 ms)', () => {
  it('builds the index once, quickly', () => {
    const start = performance.now();
    createSearchIndex(pack);
    const ms = performance.now() - start;
    console.info(
      `[search benchmark] index of ${pack.buildings.length + pack.places.length} items built in ${ms.toFixed(1)} ms`,
    );
    expect(ms).toBeLessThan(2000);
  });

  it('answers typical queries in under 50 ms', () => {
    const index = createSearchIndex(pack);
    const queries = [
      '34',
      'block 34',
      'b34',
      '34-201',
      '34201',
      'b34-201',
      'fixture hall 12',
      'fixture hall',
      'food',
      'canteen',
      'toilet',
      'atm',
      'fixture',
      'fixtrue hall',
      'hal',
      'library',
      'fixture food point 7',
      '😀',
      'ब्लॉक',
      'x'.repeat(5000),
      '',
      'zzzzqq',
      'sports point',
    ];
    const times: number[] = [];
    for (let round = 0; round < 5; round++) {
      for (const q of queries) {
        const start = performance.now();
        index.search(q, { near: [0.004, 0.004] });
        times.push(performance.now() - start);
      }
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    const p95 = times[Math.floor(times.length * 0.95)]!;
    const max = times.at(-1)!;
    console.info(
      `[search benchmark] ${times.length} searches: median ${median.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${max.toFixed(2)} ms`,
    );
    expect(p95).toBeLessThan(50);
  });
});
