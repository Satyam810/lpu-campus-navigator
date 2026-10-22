/**
 * What the search screen suggests, taken from the campus data itself: never
 * "try 34" on a map that has no block 34 (plan non-negotiable 3).
 */
import type { CampusPack } from '../../core/pack/schema';
import { isUnnamed } from '../../core/pack/names';

const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export interface SearchHints {
  /** Does the map have any block numbers at all? */
  hasBlocks: boolean;
  /** A real block number for the "nothing found" hint. */
  exampleBlock?: string;
  /** Up to four things to tap before typing. */
  suggestions: string[];
}

export function searchHints(pack: CampusPack): SearchHints {
  const blocks = pack.buildings
    .map((b) => b.blockNo)
    .filter((n): n is string => !!n)
    .sort((a, b) => {
      const an = /^\d/.test(a);
      const bn = /^\d/.test(b);
      return an !== bn ? (an ? -1 : 1) : natural.compare(a, b);
    });
  const suggestions: string[] = [];
  if (blocks[0]) suggestions.push(blocks[0]);
  // A room example only when its block is on this map.
  for (const f of pack.roomFormats) {
    const block = /^([A-Za-z]*\d+)/.exec(f.example)?.[1];
    if (block && blocks.includes(block) && !suggestions.includes(f.example))
      suggestions.push(f.example);
  }
  const names = [
    ...pack.places.map((p) => p.name),
    ...pack.buildings.filter((b) => !b.blockNo && !isUnnamed(b.name)).map((b) => b.name),
  ];
  for (const n of names) {
    if (suggestions.length >= 4) break;
    if (!suggestions.includes(n)) suggestions.push(n);
  }
  return {
    hasBlocks: blocks.length > 0,
    ...(blocks[0] !== undefined && { exampleBlock: blocks[0] }),
    suggestions: suggestions.slice(0, 4),
  };
}
