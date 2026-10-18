/**
 * Change summary between two packs (spec §11: "added/changed/removed counts,
 * list of affected destinations"). Used for publish history and, in M6, the
 * preview before publishing.
 */
import type { CampusPack } from '../../core/pack/schema';

const COLLECTIONS = [
  'buildings',
  'entrances',
  'places',
  'pathNodes',
  'pathEdges',
  'landmarks',
  'qrPoints',
  'schedules',
  'closures',
] as const;
type Collection = (typeof COLLECTIONS)[number];
type Counts = Record<Collection, number>;

export interface ChangeSummary {
  added: Counts;
  changed: Counts;
  removed: Counts;
  /** Buildings and places that were added, changed or removed (ids). */
  affectedDestinations: string[];
}

const zero = () => Object.fromEntries(COLLECTIONS.map((c) => [c, 0])) as Counts;

export function summarizeChanges(
  previous: CampusPack | undefined,
  next: CampusPack,
): ChangeSummary {
  const summary: ChangeSummary = {
    added: zero(),
    changed: zero(),
    removed: zero(),
    affectedDestinations: [],
  };
  const affected = new Set<string>();
  for (const collection of COLLECTIONS) {
    const before = new Map<string, string>(
      ((previous?.[collection] ?? []) as { id: string }[]).map((r) => [r.id, JSON.stringify(r)]),
    );
    const after = new Map<string, string>(
      ((next[collection] ?? []) as { id: string }[]).map((r) => [r.id, JSON.stringify(r)]),
    );
    const note = (id: string) => {
      if (collection === 'buildings' || collection === 'places')
        affected.add(`${collection === 'buildings' ? 'building' : 'place'}:${id}`);
    };
    for (const [id, json] of after) {
      if (!before.has(id)) {
        summary.added[collection]++;
        note(id);
      } else if (before.get(id) !== json) {
        summary.changed[collection]++;
        note(id);
      }
    }
    for (const id of before.keys()) {
      if (!after.has(id)) {
        summary.removed[collection]++;
        note(id);
      }
    }
  }
  summary.affectedDestinations = [...affected].sort();
  return summary;
}
