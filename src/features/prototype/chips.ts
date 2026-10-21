/** What each category chip lists. Pure, so it is tested without a screen. */
import type { CampusPack } from '../../core/pack/schema';
import type { Certainty } from '../../ui/certainty';
import type { Target } from './place-model';

export const CHIPS = ['blocks', 'food', 'hostels', 'gates', 'offices'] as const;
export type ChipName = (typeof CHIPS)[number];

export interface ChipTarget {
  key: string;
  block?: string;
  title: string;
  /** Translation key for the detail line. */
  categoryKey: string;
  target: Target;
  certainty: Certainty;
}

const CATEGORIES: Record<Exclude<ChipName, 'blocks' | 'gates'>, string[]> = {
  food: ['food'],
  hostels: ['hostel'],
  offices: ['office', 'admissions'],
};
const certaintyOf = (r: { verificationStatus: string }): Certainty =>
  r.verificationStatus === 'field_verified' ? 'verified' : 'approximate';
/** "9" before "10", numbers before names like "BH2". */
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function chipTargets(pack: CampusPack, chip: ChipName): ChipTarget[] {
  if (chip === 'gates')
    return pack.entrances
      .filter((e) => e.kind === 'gate')
      .map((g) => ({
        key: g.id,
        title: g.name ?? g.id,
        categoryKey: 'proto.category.gate',
        target: { type: 'gate', id: g.id },
        certainty: certaintyOf(g),
      }));
  if (chip === 'blocks')
    return pack.buildings
      .filter((b) => b.blockNo)
      .sort((a, b) => {
        const an = /^\d/.test(a.blockNo ?? ''),
          bn = /^\d/.test(b.blockNo ?? '');
        return an !== bn ? (an ? -1 : 1) : natural.compare(a.blockNo ?? '', b.blockNo ?? '');
      })
      .map((b) => ({
        key: b.id,
        ...(b.blockNo !== undefined && { block: b.blockNo }),
        title: b.name,
        categoryKey: `proto.category.${b.category}`,
        target: { type: 'building', id: b.id },
        certainty: certaintyOf(b),
      }));
  const wanted = CATEGORIES[chip];
  return [
    ...pack.buildings
      .filter((b) => wanted.includes(b.category))
      .map((b) => ({
        key: b.id,
        ...(b.blockNo !== undefined && { block: b.blockNo }),
        title: b.name,
        categoryKey: `proto.category.${b.category}`,
        target: { type: 'building', id: b.id } as Target,
        certainty: certaintyOf(b),
      })),
    ...pack.places
      .filter((p) => wanted.includes(p.category))
      .map((p) => ({
        key: p.id,
        title: p.name,
        categoryKey: `proto.category.${p.category}`,
        target: { type: 'place', id: p.id } as Target,
        certainty: certaintyOf(p),
      })),
  ];
}
