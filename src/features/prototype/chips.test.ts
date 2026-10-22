import { describe, expect, it } from 'vitest';
import { chipTargets } from './chips';
import { sampleCampus } from './sample-campus';

const pack = sampleCampus();

describe('category chips', () => {
  it('Blocks lists every building with a block number on the map, in number order', () => {
    const blocks = chipTargets(pack, 'blocks');
    const withNumbers = pack.buildings.filter((b) => b.blockNo).map((b) => b.id);
    expect(blocks.map((r) => r.target.id).sort()).toEqual([...withNumbers].sort());
    expect(blocks.map((r) => r.block)).toEqual([
      '30',
      '31',
      '32',
      '33',
      '34',
      '35',
      '36',
      '37',
      '38',
      'BH2',
    ]);
  });

  it('Food, Hostels and Offices use the categories', () => {
    expect(chipTargets(pack, 'food').map((r) => r.target.id)).toEqual(['p-food']);
    expect(chipTargets(pack, 'hostels').map((r) => r.target.id)).toEqual(['b-bh2']);
    expect(chipTargets(pack, 'offices').map((r) => r.target.id)).toEqual(['b-31', 'p-admissions']);
  });

  it('Gates lists the campus gates', () => {
    expect(chipTargets(pack, 'gates').map((r) => r.target)).toEqual([
      { type: 'gate', id: 'en-gate-1' },
      { type: 'gate', id: 'en-gate-2' },
    ]);
  });
});
