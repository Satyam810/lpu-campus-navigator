/**
 * Campus search (spec §9).
 *
 * Ranking, best first:
 *   room number > block number > dictionary term > exact name or alias >
 *   category > name prefix > other word matches > typo matches;
 * then verified before unverified, then nearer first (distance is computed on
 * the phone; the position never leaves it), then text score and name.
 *
 * Every result says where directions end (`endsAt`): a building entrance
 * (plus the room's floor when known), an outdoor place, or a landmark. Never
 * indoor directions. The UI turns `endsAt` into translated text.
 */
import MiniSearch, { type SearchResult as MiniResult } from 'minisearch';
import { distanceM, type LngLat } from '../geo/distance';
import type { CampusPack, Entrance } from '../pack/schema';
import { computeNavigability, type NavigabilityIndex } from '../validate/navigability';
import { categoryForWord } from './categories';
import { compact, normalizeQuery, normalizeText } from './normalize';
import { matchAnyRoomFormat, parseQuery } from './parse';

export type TargetType = 'building' | 'place' | 'landmark';

export type MatchKind =
  'room' | 'block' | 'dictionary' | 'name' | 'alias' | 'category' | 'prefix' | 'word' | 'fuzzy';

const TIER: Record<MatchKind, number> = {
  room: 100,
  block: 95,
  dictionary: 90,
  name: 85,
  alias: 85,
  category: 70,
  prefix: 60,
  word: 50,
  fuzzy: 40,
};

export interface RoomInfo {
  /** As written on the door or typed, e.g. "34-201". */
  label?: string;
  floor?: number;
}

export type EndsAt =
  | { kind: 'entrance'; buildingId: string; entrance: 'main' | 'other'; room?: RoomInfo }
  | { kind: 'no_public_entrance'; buildingId: string }
  | { kind: 'place' }
  | { kind: 'landmark' };

export interface SearchResult {
  target: { type: TargetType; id: string };
  name: string;
  blockNo?: string;
  category?: string;
  matchedBy: MatchKind;
  /** The record itself is field-verified. */
  verified: boolean;
  /** Ground-truth rule (spec §6.3): "approximate" shows the not-yet-verified badge. */
  navigability: 'full' | 'approximate';
  /** Metres from the user's position, when one was given. */
  distanceM?: number;
  endsAt: EndsAt;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  /** "Did you mean…" names, when nothing matched. */
  suggestions: string[];
  /** Categories present on campus, for quick chips and the no-result screen. */
  categories: string[];
}

export interface SearchOptions {
  /** User position, used only on the device to sort by distance. */
  near?: LngLat;
  limit?: number;
}

export interface SearchIndex {
  search(query: string, options?: SearchOptions): SearchResponse;
}

interface Doc {
  key: string;
  type: TargetType;
  id: string;
  name: string;
  nameHi: string;
  aliases: string;
  terms: string;
  category?: string;
  blockNo?: string;
  point: LngLat;
  verified: boolean;
  buildingId?: string;
  floor?: number;
  roomFrom?: string;
  roomTo?: string;
}

const tokenize = (text: string) => text.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const processTerm = (term: string) => normalizeText(term) || null;
/** Typo tolerance: none for short words, 1 edit from 4 letters, 2 from 7 (covers swapped letters). */
const fuzzy = (term: string) => (term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0);

const keyOf = (type: TargetType, id: string) => `${type}:${id}`;

function centroid(ring: readonly LngLat[]): LngLat {
  const pts = ring.slice(0, -1);
  const n = Math.max(pts.length, 1);
  return [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
}

export function createSearchIndex(pack: CampusPack): SearchIndex {
  const navigability: NavigabilityIndex = computeNavigability(pack);
  const verified = (r: { verificationStatus: string }) => r.verificationStatus === 'field_verified';

  const dictionaryTerms = new Map<string, string[]>();
  for (const entry of pack.searchDictionary) {
    if (entry.mapsTo.type === 'category') continue;
    const key = keyOf(entry.mapsTo.type, entry.mapsTo.id);
    dictionaryTerms.set(key, [...(dictionaryTerms.get(key) ?? []), entry.term]);
  }

  const docs: Doc[] = [
    ...pack.buildings.map((b) => ({
      key: keyOf('building', b.id),
      type: 'building' as const,
      id: b.id,
      name: b.name,
      nameHi: b.nameHi ?? '',
      aliases: b.aliases.join(' '),
      terms: (dictionaryTerms.get(keyOf('building', b.id)) ?? []).join(' '),
      category: b.category,
      ...(b.blockNo !== undefined && { blockNo: b.blockNo }),
      point: centroid(b.footprint[0] ?? []),
      verified: verified(b),
    })),
    ...pack.places.map((p) => ({
      key: keyOf('place', p.id),
      type: 'place' as const,
      id: p.id,
      name: p.name,
      nameHi: p.nameHi ?? '',
      aliases: p.aliases.join(' '),
      terms: (dictionaryTerms.get(keyOf('place', p.id)) ?? []).join(' '),
      category: p.category,
      point: p.point,
      verified: verified(p),
      ...(p.buildingId !== undefined && { buildingId: p.buildingId }),
      ...(p.floor !== undefined && { floor: p.floor }),
      ...(p.roomFrom !== undefined && { roomFrom: p.roomFrom }),
      ...(p.roomTo !== undefined && { roomTo: p.roomTo }),
    })),
    ...pack.landmarks.map((l) => ({
      key: keyOf('landmark', l.id),
      type: 'landmark' as const,
      id: l.id,
      name: l.name,
      nameHi: l.nameHi ?? '',
      aliases: '',
      terms: (dictionaryTerms.get(keyOf('landmark', l.id)) ?? []).join(' '),
      point: l.point,
      verified: verified(l),
    })),
  ];
  const docByKey = new Map(docs.map((d) => [d.key, d]));

  const mini = new MiniSearch<Doc>({
    idField: 'key',
    fields: ['name', 'nameHi', 'aliases', 'terms'],
    tokenize,
    processTerm,
    searchOptions: {
      boost: { name: 3, nameHi: 3, aliases: 2, terms: 2 },
      prefix: true,
      fuzzy,
      combineWith: 'AND',
    },
  });
  mini.addAll(docs);

  // Exact lookups
  const addTo = (map: Map<string, string[]>, text: string, key: string) => {
    const k = normalizeText(text);
    if (k) map.set(k, [...(map.get(k) ?? []), key]);
  };
  const byName = new Map<string, string[]>();
  const byAlias = new Map<string, string[]>();
  for (const d of docs) {
    addTo(byName, d.name, d.key);
    if (d.nameHi) addTo(byName, d.nameHi, d.key);
  }
  for (const b of pack.buildings)
    for (const a of b.aliases) addTo(byAlias, a, keyOf('building', b.id));
  for (const p of pack.places) for (const a of p.aliases) addTo(byAlias, a, keyOf('place', p.id));

  const byTerm = new Map<string, { keys: string[]; categories: string[] }>();
  for (const entry of pack.searchDictionary) {
    const term = normalizeText(entry.term);
    const slot = byTerm.get(term) ?? { keys: [], categories: [] };
    if (entry.mapsTo.type === 'category') slot.categories.push(entry.mapsTo.id);
    else slot.keys.push(keyOf(entry.mapsTo.type, entry.mapsTo.id));
    byTerm.set(term, slot);
  }

  const byBlock = new Map<string, string>();
  for (const b of pack.buildings) {
    if (b.blockNo !== undefined) byBlock.set(compact(b.blockNo).replace(/^0+(?=\d)/, ''), b.id);
  }
  const blockKey = (block: string) => compact(block).replace(/^0+(?=\d)/, '');

  const categoryCounts = new Map<string, number>();
  for (const p of pack.places)
    categoryCounts.set(p.category, (categoryCounts.get(p.category) ?? 0) + 1);
  const categories = [...categoryCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c)
    .slice(0, 8);

  const publicEntrances = new Map<string, Entrance[]>();
  for (const e of pack.entrances) {
    if (e.buildingId !== null && e.access === 'public') {
      publicEntrances.set(e.buildingId, [...(publicEntrances.get(e.buildingId) ?? []), e]);
    }
  }

  function buildingEndsAt(buildingId: string, room?: RoomInfo): EndsAt {
    const entrances = publicEntrances.get(buildingId) ?? [];
    if (entrances.length === 0) return { kind: 'no_public_entrance', buildingId };
    return {
      kind: 'entrance',
      buildingId,
      entrance: entrances.some((e) => e.kind === 'main') ? 'main' : 'other',
      ...(room && { room }),
    };
  }

  function roomOfPlace(d: Doc): RoomInfo | undefined {
    if (d.roomFrom === undefined && d.floor === undefined) return undefined;
    return {
      ...(d.roomFrom !== undefined && { label: d.roomFrom.toUpperCase() }),
      ...(d.floor !== undefined && { floor: d.floor }),
    };
  }

  function endsAtOf(d: Doc, room?: RoomInfo): EndsAt {
    if (d.type === 'landmark') return { kind: 'landmark' };
    if (d.type === 'building') return buildingEndsAt(d.id, room);
    if (d.buildingId !== undefined) return buildingEndsAt(d.buildingId, room ?? roomOfPlace(d));
    return { kind: 'place' };
  }

  /** Does a place's room range (e.g. 1-201..1-210) contain this room? */
  function placeHasRoom(
    d: Doc,
    block: string,
    floor: number | undefined,
    room: string | undefined,
  ): boolean {
    if (d.roomFrom === undefined) return false;
    const from = matchAnyRoomFormat(d.roomFrom, pack.roomFormats);
    const to = matchAnyRoomFormat(d.roomTo ?? d.roomFrom, pack.roomFormats);
    if (!from || !to || blockKey(from.block) !== blockKey(block)) return false;
    const value = (m: { floor?: number; room?: string }) =>
      (m.floor ?? 0) * 10_000 + Number(m.room ?? 0);
    const wanted = value({
      ...(floor !== undefined && { floor }),
      ...(room !== undefined && { room }),
    });
    return value(from) <= wanted && wanted <= value(to);
  }

  return {
    search(raw, options = {}) {
      const query = normalizeQuery(raw);
      if (query === '') return { query, results: [], suggestions: [], categories };

      const found = new Map<string, { kind: MatchKind; score: number; room?: RoomInfo }>();
      const add = (key: string, kind: MatchKind, score = 0, room?: RoomInfo) => {
        const existing = found.get(key);
        if (!existing || TIER[kind] > TIER[existing.kind]) {
          found.set(key, { kind, score, ...(room && { room }) });
        } else if (TIER[kind] === TIER[existing.kind]) {
          existing.score = Math.max(existing.score, score);
        }
      };
      const addCategory = (category: string) => {
        for (const d of docs)
          if (d.type !== 'landmark' && d.category === category) add(d.key, 'category');
      };

      const parsed = parseQuery(query, pack.roomFormats);
      if (parsed.room) {
        const { block, floor, room } = parsed.room;
        const buildingId = byBlock.get(blockKey(block));
        if (buildingId) {
          const info: RoomInfo = {
            label: parsed.rest.toUpperCase(),
            ...(floor !== undefined && { floor }),
          };
          add(keyOf('building', buildingId), 'room', 0, info);
          for (const d of docs) {
            if (
              d.type === 'place' &&
              d.buildingId === buildingId &&
              placeHasRoom(d, block, floor, room)
            ) {
              add(d.key, 'room', 0, info);
            }
          }
        }
      }
      const blockMatch = byBlock.get(blockKey(parsed.block ?? query));
      if (blockMatch) add(keyOf('building', blockMatch), 'block');

      const term = byTerm.get(query);
      for (const key of term?.keys ?? []) add(key, 'dictionary');
      for (const category of term?.categories ?? []) addCategory(category);
      for (const key of byName.get(query) ?? []) add(key, 'name');
      for (const key of byAlias.get(query) ?? []) add(key, 'alias');

      const category = categoryForWord(query) ?? (categoryCounts.has(query) ? query : undefined);
      if (category) addCategory(category);

      for (const hit of mini.search(query) as (MiniResult & { id: string })[]) {
        const d = docByKey.get(hit.id);
        if (!d) continue;
        const exactWords = hit.queryTerms.every((t) => hit.terms.includes(t));
        const kind: MatchKind = normalizeText(d.name).startsWith(query)
          ? 'prefix'
          : exactWords
            ? 'word'
            : 'fuzzy';
        add(d.key, kind, hit.score);
      }

      const results: SearchResult[] = [];
      for (const [key, match] of found) {
        const d = docByKey.get(key);
        if (!d) continue;
        const nav =
          d.type === 'landmark'
            ? d.verified
              ? 'full'
              : 'approximate'
            : navigability.get(d.type, d.id).level;
        results.push({
          target: { type: d.type, id: d.id },
          name: d.name,
          ...(d.blockNo !== undefined && { blockNo: d.blockNo }),
          ...(d.category !== undefined && { category: d.category }),
          matchedBy: match.kind,
          verified: d.verified,
          navigability: nav,
          ...(options.near && { distanceM: distanceM(options.near, d.point) }),
          endsAt: endsAtOf(d, match.room),
        });
      }
      const scoreOf = (r: SearchResult) => found.get(keyOf(r.target.type, r.target.id))?.score ?? 0;
      results.sort(
        (a, b) =>
          TIER[b.matchedBy] - TIER[a.matchedBy] ||
          Number(b.verified) - Number(a.verified) ||
          (a.distanceM ?? 0) - (b.distanceM ?? 0) ||
          scoreOf(b) - scoreOf(a) ||
          a.name.localeCompare(b.name),
      );

      const limited = results.slice(0, options.limit ?? 20);
      const suggestions =
        limited.length > 0
          ? []
          : [
              ...new Set(
                mini
                  .search(query, { combineWith: 'OR', prefix: true, fuzzy: 0.34 })
                  .slice(0, 5)
                  .map((hit) => docByKey.get(String(hit.id))?.name)
                  .filter((name): name is string => name !== undefined),
              ),
            ].slice(0, 3);
      return { query, results: limited, suggestions, categories };
    },
  };
}
