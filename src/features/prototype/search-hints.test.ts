import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { campusPackSchema } from '../../core/pack/schema';
import { sampleCampus } from './sample-campus';
import { searchHints } from './search-hints';

const lpu = campusPackSchema.parse(
  JSON.parse(readFileSync('public/data/lpu-osm.pack.json', 'utf8')),
);

describe('search hints come from the data', () => {
  it('a campus with block numbers suggests a real block and a room in a real block', () => {
    const h = searchHints(sampleCampus());
    expect(h.hasBlocks).toBe(true);
    expect(h.exampleBlock).toBe('30');
    expect(h.suggestions).toContain('30');
    expect(h.suggestions).toContain('34-201'); // the room format's example, and block 34 exists
    expect(h.suggestions.length).toBeLessThanOrEqual(4);
  });

  it('the OSM campus has no block numbers: no block or room suggestions, only real names', () => {
    const h = searchHints(lpu);
    expect(h.hasBlocks).toBe(false);
    expect(h.exampleBlock).toBeUndefined();
    expect(h.suggestions.some((s) => /^\d/.test(s))).toBe(false);
    for (const s of h.suggestions) {
      const known = [...lpu.buildings.map((b) => b.name), ...lpu.places.map((p) => p.name)];
      expect(known).toContain(s);
    }
    expect(h.suggestions).not.toContain('Unnamed building');
  });
});
