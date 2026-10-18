import { describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../../tests/fixtures/campus/fixture-campus';
import type { CampusPack } from '../pack/schema';
import { MAX_QUERY_LENGTH, normalizeQuery } from './normalize';
import { parseQuery } from './parse';
import { createSearchIndex } from './search';

function index(change: (p: CampusPack) => void = () => {}) {
  const pack = fixtureCampus();
  change(pack);
  return createSearchIndex(pack);
}
const top = (query: string, change?: (p: CampusPack) => void) =>
  index(change).search(query).results[0];
const ids = (query: string, change?: (p: CampusPack) => void) =>
  index(change)
    .search(query)
    .results.map((r) => `${r.target.type}:${r.target.id}`);

describe('normalizeQuery', () => {
  it.each([
    ['  BLOCK   34 ', 'block 34'],
    ['Block\t34\n', 'block 34'],
    ['３４－２０１', '34-201'], // full-width digits from some keyboards
    ['Café', 'cafe'],
    ['block 34 😀', 'block 34'],
    ['ब्लॉक 34', 'ब्लॉक 34'], // Devanagari is kept intact
    ['<script>', 'script'],
    ['', ''],
    ['   ', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(normalizeQuery(raw)).toBe(expected);
  });

  it(`cuts very long input to ${MAX_QUERY_LENGTH} characters`, () => {
    expect(normalizeQuery('a'.repeat(100_000)).length).toBeLessThanOrEqual(MAX_QUERY_LENGTH);
  });
});

describe('parseQuery: block and room numbers (spec §9)', () => {
  const formats = fixtureCampus().roomFormats;

  it.each(['34', 'block 34', 'b34', 'blk-34', 'b 34', 'blk.34', 'block-34', 'BLOCK34'])(
    '%j is block 34',
    (q) => {
      expect(parseQuery(normalizeQuery(q), formats)).toMatchObject({ block: '34' });
    },
  );

  it.each(['34-201', '34201', '34 201', 'b34-201', 'block 34-201', 'blk 34 201'])(
    '%j is block 34, floor 2, room 01',
    (q) => {
      expect(parseQuery(normalizeQuery(q), formats).room).toEqual({
        block: '34',
        floor: 2,
        room: '01',
      });
    },
  );

  it.each(['food', 'b', 'block', '34-2011', 'b34x', ''])('%j is neither', (q) => {
    const parsed = parseQuery(normalizeQuery(q), formats);
    expect(parsed.block).toBeUndefined();
    expect(parsed.room).toBeUndefined();
  });

  it('extra room templates are used when added', () => {
    const extra = [
      ...formats,
      {
        id: 'rf-hostel',
        template: 'BH{block}-{room:3}',
        description: 'Fixture hostel rooms',
        example: 'BH1-101',
      },
    ];
    expect(parseQuery('bh1-101', extra).room).toEqual({ block: '1', room: '101' });
  });
});

describe('search: what comes first', () => {
  it('a block number finds that block first', () => {
    for (const q of ['1', 'block 1', 'b1', 'blk-1']) {
      expect(top(q)).toMatchObject({ target: { type: 'building', id: 'b-1' }, matchedBy: 'block' });
    }
  });

  it('a room number finds the block, and says the floor', () => {
    const result = top('1-201');
    expect(result).toMatchObject({ target: { id: 'b-1' }, matchedBy: 'room' });
    expect(result?.endsAt).toEqual({
      kind: 'entrance',
      buildingId: 'b-1',
      entrance: 'main',
      room: { label: '1-201', floor: 2 },
    });
  });

  it.each(['1201', '1 201', 'b1-201'])('room typed as %j works too', (q) => {
    expect(top(q)).toMatchObject({ target: { id: 'b-1' }, matchedBy: 'room' });
  });

  it('a room number also lists a named place with that room', () => {
    expect(ids('1-201')).toContain('place:p-lab');
  });

  it('a room in a block that does not exist finds nothing exact', () => {
    expect(
      index()
        .search('9-201')
        .results.filter((r) => r.matchedBy === 'room'),
    ).toEqual([]);
  });

  it('dictionary nicknames and Hinglish terms', () => {
    expect(top('fixture canteen')).toMatchObject({
      target: { id: 'p-food' },
      matchedBy: 'dictionary',
    });
    const hinglish = (p: CampusPack) =>
      p.searchDictionary.push({
        term: 'khana ghar',
        mapsTo: { type: 'place', id: 'p-food' },
        kind: 'hinglish',
        verificationStatus: 'unverified',
      });
    expect(top('khana ghar', hinglish)).toMatchObject({
      target: { id: 'p-food' },
      matchedBy: 'dictionary',
    });
  });

  it('aliases', () => {
    expect(top('fb1')).toMatchObject({ target: { id: 'b-1' }, matchedBy: 'alias' });
  });

  it('exact names', () => {
    expect(top('fixture food court')).toMatchObject({
      target: { id: 'p-food' },
      matchedBy: 'name',
    });
  });

  it('categories, including everyday words for them', () => {
    expect(top('food')).toMatchObject({ target: { id: 'p-food' }, matchedBy: 'category' });
    expect(top('canteen')).toMatchObject({ target: { id: 'p-food' }, matchedBy: 'category' });
    const withWashroom = (p: CampusPack) =>
      p.places.push({
        ...p.places[0]!,
        id: 'p-wc',
        name: 'Fixture Restroom A',
        category: 'washroom',
        nodeId: 'n-j2',
        point: [0.0049, 0.005],
        scheduleId: undefined as never,
      });
    expect(
      top('toilet', (p) => {
        withWashroom(p);
        delete p.places.at(-1)!.scheduleId;
      }),
    ).toMatchObject({ target: { id: 'p-wc' }, matchedBy: 'category' });
  });

  it('name prefixes while typing', () => {
    expect(ids('fixture fou')[0]).toBe('landmark:lm-fountain');
  });

  it('one typo is forgiven', () => {
    expect(top('fixture fountian')).toMatchObject({ target: { id: 'lm-fountain' } });
    expect(top('fixtrue food court')).toMatchObject({ target: { id: 'p-food' } });
  });

  it('verified places rank above unverified ones on a tie', () => {
    const order = ids('fixture block');
    expect(order.indexOf('building:b-1')).toBeLessThan(order.indexOf('building:b-2'));
  });

  it('then the closer one comes first (distance computed on the phone)', () => {
    const bothVerified = (p: CampusPack) =>
      Object.assign(p.buildings[1]!, {
        verificationStatus: 'field_verified',
        verifiedAt: '2026-09-01T00:00:00Z',
      });
    const pack = fixtureCampus();
    bothVerified(pack);
    const results = createSearchIndex(pack).search('fixture block', {
      near: [0.0062, 0.0062],
    }).results;
    expect(results[0]?.target.id).toBe('b-2');
    expect(results[0]?.distanceM).toBeGreaterThan(0);
  });
});

describe('search: where directions end (spec §9, never implies indoor directions)', () => {
  it('a building: its main entrance', () => {
    expect(top('fixture block 1')?.endsAt).toEqual({
      kind: 'entrance',
      buildingId: 'b-1',
      entrance: 'main',
    });
  });

  it('a place inside a building: the entrance, then the floor', () => {
    expect(top('fixture lab')?.endsAt).toEqual({
      kind: 'entrance',
      buildingId: 'b-1',
      entrance: 'main',
      room: { label: '1-201', floor: 2 },
    });
  });

  it('an outdoor place: the place itself', () => {
    expect(top('fixture food court')?.endsAt).toEqual({ kind: 'place' });
  });

  it('a landmark: the nearest walkway', () => {
    expect(top('fixture fountain')?.endsAt).toEqual({ kind: 'landmark' });
  });

  it('a building without a public entrance says so', () => {
    const r = top('fixture block 2', (p) =>
      p.entrances.filter((e) => e.buildingId === 'b-2').forEach((e) => (e.access = 'staff')),
    );
    expect(r?.endsAt).toEqual({ kind: 'no_public_entrance', buildingId: 'b-2' });
  });

  it('flags approximate (unverified) results', () => {
    const results = index().search('fixture block').results;
    expect(results.find((r) => r.target.id === 'b-2')?.navigability).toBe('approximate');
    expect(results.find((r) => r.target.id === 'b-1')?.navigability).toBe('full');
  });
});

describe('search: messy input never breaks (spec §9)', () => {
  it.each([
    '',
    '   ',
    '😀😀😀',
    'ब्लॉक',
    '!!!',
    '\u0000\u0001',
    "'; drop table places;--",
    'x'.repeat(100_000),
    '١٢٣',
    '-',
    '34--',
    '{block}',
  ])('%j returns a response without throwing', (q) => {
    const response = index().search(q);
    expect(Array.isArray(response.results)).toBe(true);
  });

  it('empty query: no results, but categories to choose from', () => {
    const response = index().search('   ');
    expect(response.results).toEqual([]);
    expect(response.categories).toEqual(expect.arrayContaining(['food']));
  });

  it('no result: "did you mean" suggestions and categories', () => {
    const response = index().search('fountain zzzzqq');
    expect(response.results).toEqual([]);
    expect(response.suggestions).toContain('Fixture Fountain');
    expect(response.categories.length).toBeGreaterThan(0);
  });

  it('finds Hindi names', () => {
    expect(top('फव्वारा', (p) => (p.landmarks[0]!.nameHi = 'फव्वारा'))).toMatchObject({
      target: { id: 'lm-fountain' },
    });
  });
});

describe('search: more data shapes', () => {
  it('a room inside a place’s room range lists that place; outside the range does not', () => {
    const range = (p: CampusPack) => (p.places[1]!.roomTo = '1-210');
    expect(ids('1-205', range)).toContain('place:p-lab');
    expect(ids('1-211', range)).not.toContain('place:p-lab');
    expect(ids('1-301', range)).not.toContain('place:p-lab');
  });

  it('a dictionary term can point to a whole category', () => {
    const chai = (p: CampusPack) =>
      p.searchDictionary.push({
        term: 'chai',
        mapsTo: { type: 'category', id: 'food' },
        kind: 'hinglish',
        verificationStatus: 'unverified',
      });
    expect(top('chai', chai)).toMatchObject({ target: { id: 'p-food' }, matchedBy: 'category' });
  });

  it('block names with letters (e.g. "BH1") match however they are typed', () => {
    const hostel = (p: CampusPack) => (p.buildings[1]!.blockNo = 'BH1');
    for (const q of ['bh1', 'BH-1', 'bh 1']) {
      expect(top(q, hostel)).toMatchObject({ target: { id: 'b-2' }, matchedBy: 'block' });
    }
  });

  it('leading zeros in block numbers are ignored', () => {
    expect(top('01')).toMatchObject({ target: { id: 'b-1' }, matchedBy: 'block' });
  });

  it('respects the result limit', () => {
    expect(index().search('fixture', { limit: 2 }).results).toHaveLength(2);
  });

  it('a category with no places returns nothing for that category', () => {
    expect(
      index()
        .search('atm')
        .results.filter((r) => r.matchedBy === 'category'),
    ).toEqual([]);
  });
});
