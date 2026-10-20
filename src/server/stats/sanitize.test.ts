import { describe, expect, it } from 'vitest';
import { sanitizeStat } from './sanitize';

describe('sanitizeStat (spec §14: aggregate counters only, nothing personal)', () => {
  it('accepts known metrics without a dimension', () => {
    expect(sanitizeStat({ metric: 'app_open' })).toEqual({ metric: 'app_open', dimension: '' });
  });

  it('rejects unknown metrics', () => {
    expect(sanitizeStat({ metric: 'user_location' })).toBeUndefined();
    expect(sanitizeStat({ metric: 42 })).toBeUndefined();
    expect(sanitizeStat(null)).toBeUndefined();
  });

  it('route failures keep only a known reason', () => {
    expect(sanitizeStat({ metric: 'route_failed', dimension: 'off_campus' })).toEqual({
      metric: 'route_failed',
      dimension: 'off_campus',
    });
    expect(sanitizeStat({ metric: 'route_failed', dimension: 'my house at 31.25,75.70' })).toEqual({
      metric: 'route_failed',
      dimension: 'other',
    });
  });

  it('no-result search terms are normalized and capped at 40 characters', () => {
    expect(sanitizeStat({ metric: 'search_no_result', dimension: '  Uni   MALL 😀 ' })).toEqual({
      metric: 'search_no_result',
      dimension: 'uni mall',
    });
    expect(
      sanitizeStat({ metric: 'search_no_result', dimension: 'x'.repeat(500) })?.dimension.length,
    ).toBe(40);
  });

  it('room numbers are kept (useful), but anything that looks like a phone number or coordinates is dropped', () => {
    expect(sanitizeStat({ metric: 'search_no_result', dimension: '34-201' })?.dimension).toBe(
      '34-201',
    );
    expect(sanitizeStat({ metric: 'search_no_result', dimension: '98765 43210' })?.dimension).toBe(
      '',
    );
    expect(
      sanitizeStat({ metric: 'search_no_result', dimension: '31.2532, 75.7034' })?.dimension,
    ).toBe('');
    expect(
      sanitizeStat({ metric: 'search_no_result', dimension: 'name@example.com' })?.dimension,
    ).toBe('');
  });

  it('other metrics never carry a dimension', () => {
    expect(sanitizeStat({ metric: 'search', dimension: 'anything' })).toEqual({
      metric: 'search',
      dimension: '',
    });
  });
});
