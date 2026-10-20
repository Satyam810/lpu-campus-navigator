/**
 * Anonymous product metrics (spec §14): daily counters only. No user ids, no
 * IP addresses, no locations. This decides what a counter may record.
 */
import type { RouteFailure } from '../../core/routing/route';
import { normalizeQuery } from '../../core/search/normalize';

export const METRICS = [
  'app_open',
  'search',
  'search_no_result',
  'search_result_tap',
  'route_requested',
  'route_failed',
  'pack_download_failed',
] as const;
export type Metric = (typeof METRICS)[number];

const ROUTE_FAILURES: readonly RouteFailure[] = [
  'off_campus',
  'unknown_start',
  'unknown_destination',
  'no_public_entrance',
  'closed',
  'unreachable',
  'already_there',
];
const MAX_TERM_LENGTH = 40;
/** 7+ digits: phone numbers, coordinates, ids. Room numbers like "34-201" have 5. */
const TOO_MANY_DIGITS = 7;

export interface Stat {
  metric: Metric;
  dimension: string;
}

/** Returns the counter to increment, or undefined to ignore the request. */
export function sanitizeStat(input: unknown): Stat | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  const { metric, dimension } = input as { metric?: unknown; dimension?: unknown };
  if (typeof metric !== 'string' || !(METRICS as readonly string[]).includes(metric))
    return undefined;
  const raw = typeof dimension === 'string' ? dimension : '';

  if (metric === 'route_failed') {
    return {
      metric,
      dimension: (ROUTE_FAILURES as readonly string[]).includes(raw) ? raw : 'other',
    };
  }
  if (metric === 'search_no_result') {
    const looksPersonal = raw.includes('@') || (raw.match(/\d/g) ?? []).length >= TOO_MANY_DIGITS;
    return {
      metric,
      dimension: looksPersonal ? '' : normalizeQuery(raw).slice(0, MAX_TERM_LENGTH).trim(),
    };
  }
  return { metric: metric as Metric, dimension: '' };
}
