/**
 * Opening hours (spec §6.2 schedules, exceptions, closures; §10 reliability).
 *
 * All campus times are India time. India has used a fixed UTC+05:30 offset
 * with no daylight saving since 1945, so we convert with that fixed offset and
 * never use the device's local-time functions. A phone set to another timezone
 * gets the same answers. (The device clock itself may still be wrong; that is
 * why time alone never blocks a route, see spec §10.)
 */
import type { Closure, Schedule, ScheduleException, Weekday } from '../pack/schema';

const IST_OFFSET_MIN = 5 * 60 + 30;
const MINUTE_MS = 60_000;
const DAY_MIN = 24 * 60;
const WEEKDAYS: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** How far ahead we look for the next opening or closing time. */
const HORIZON_DAYS = 7;

/** A verified schedule not re-checked for longer than this is treated as unreliable (spec §7). */
export const STALE_AFTER_DAYS = 180;

export interface KolkataTime {
  /** "YYYY-MM-DD" */
  date: string;
  weekday: Weekday;
  /** Minutes since midnight, 0–1439. */
  minute: number;
}

export function toKolkata(instant: Date): KolkataTime {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MIN * MINUTE_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    weekday: WEEKDAYS[shifted.getUTCDay()] ?? 'sun',
    minute: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** India-time date + minutes since midnight (may exceed one day) -> instant. */
function fromKolkata(date: string, minute: number): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) + (minute - IST_OFFSET_MIN) * MINUTE_MS;
}

function addDays(date: string, days: number): string {
  return new Date(fromKolkata(date, IST_OFFSET_MIN) + days * DAY_MIN * MINUTE_MS)
    .toISOString()
    .slice(0, 10);
}

function weekdayOf(date: string): Weekday {
  return toKolkata(new Date(fromKolkata(date, 12 * 60))).weekday;
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

export type HoursVerification = 'verified' | 'unverified' | 'stale' | 'disputed';

export interface HoursStatus {
  /** "unknown" when there is no schedule at all. */
  state: 'open' | 'closed' | 'unknown';
  /**
   * True only when the answer can be trusted: a confirmed closure, or a schedule
   * that is field-verified (or from the university) and not stale. Only reliable
   * "closed" answers may exclude a route (spec §10).
   */
  reliable: boolean;
  /** What decided the state. */
  basis: 'schedule' | 'exception' | 'closure' | 'no_schedule';
  verification: HoursVerification;
  /** When the state next changes, within the next 7 days. */
  nextChange?: Date;
  exceptionReason?: string;
  closureReason?: string;
  /** An unconfirmed closure report is active: show a warning, don't block. */
  reportedClosure?: string;
}

export interface HoursQuery {
  schedule: Schedule | undefined;
  /** May include exceptions for other schedules; they are ignored. */
  exceptions: readonly ScheduleException[];
  /** Closures for this target only. */
  closures: readonly Closure[];
  now: Date;
}

export function getHoursStatus({ schedule, exceptions, closures, now }: HoursQuery): HoursStatus {
  const t = now.getTime();
  const active = closures.filter(
    (c) => Date.parse(c.startsAt) <= t && (c.endsAt === undefined || t < Date.parse(c.endsAt)),
  );
  const confirmed = active.find((c) => c.reliability === 'confirmed');
  if (confirmed) {
    return {
      state: 'closed',
      reliable: true,
      basis: 'closure',
      verification: 'verified',
      closureReason: confirmed.reason,
      ...(confirmed.endsAt !== undefined && { nextChange: new Date(confirmed.endsAt) }),
    };
  }
  const reported = active.find((c) => c.reliability === 'reported');
  const warning = reported ? { reportedClosure: reported.reason } : {};

  if (!schedule) {
    return {
      state: 'unknown',
      reliable: false,
      basis: 'no_schedule',
      verification: 'unverified',
      ...warning,
    };
  }

  const verification = verificationOf(schedule, now);
  const own = exceptions.filter((e) => e.scheduleId === schedule.id);
  const today = toKolkata(now).date;
  const todaysException = exceptionFor(own, today);
  const intervals = openIntervals(schedule, own, today);
  const current = intervals.find(([start, end]) => start <= t && t < end);
  const horizonEnd = fromKolkata(addDays(today, HORIZON_DAYS), 0);

  let nextChange: number | undefined;
  if (current) {
    nextChange = current[1] < horizonEnd ? current[1] : undefined;
  } else {
    nextChange = intervals.find(([start]) => start > t)?.[0];
  }

  return {
    state: current ? 'open' : 'closed',
    reliable: verification === 'verified',
    basis: todaysException ? 'exception' : 'schedule',
    verification,
    ...(nextChange !== undefined && { nextChange: new Date(nextChange) }),
    ...(todaysException && { exceptionReason: todaysException.reason }),
    ...warning,
  };
}

function verificationOf(schedule: Schedule, now: Date): HoursVerification {
  if (schedule.verificationStatus === 'disputed') return 'disputed';
  if (schedule.verificationStatus === 'field_verified') {
    const ageDays = (now.getTime() - Date.parse(schedule.verifiedAt ?? '')) / (DAY_MIN * MINUTE_MS);
    return ageDays > STALE_AFTER_DAYS || Number.isNaN(ageDays) ? 'stale' : 'verified';
  }
  return schedule.dataSource === 'university' ? 'verified' : 'unverified';
}

function exceptionFor(exceptions: readonly ScheduleException[], date: string) {
  // ISO dates compare correctly as strings.
  return exceptions.find((e) => e.dateFrom <= date && date <= e.dateTo);
}

/** The opening intervals listed for one calendar day, as [startMin, endMin] pairs. */
function dayIntervals(schedule: Schedule, exceptions: readonly ScheduleException[], date: string) {
  const exception = exceptionFor(exceptions, date);
  let hours: readonly (readonly [string, string])[];
  if (exception?.kind === 'closed') hours = [];
  else if (exception?.kind === 'open') hours = exception.hours ?? [['00:00', '24:00']];
  else if (exception?.kind === 'special_hours') hours = exception.hours ?? [];
  else hours = schedule.weekly[weekdayOf(date)] ?? [];

  return hours.flatMap(([from, to]): [number, number][] => {
    const start = toMinutes(from);
    const end = toMinutes(to);
    if (start === end) return [];
    // End before start: runs past midnight into the next day.
    return [[start, end < start ? end + DAY_MIN : end]];
  });
}

/** Absolute, merged opening intervals from yesterday (for overnight hours) to the horizon. */
function openIntervals(
  schedule: Schedule,
  exceptions: readonly ScheduleException[],
  today: string,
): [number, number][] {
  const raw: [number, number][] = [];
  for (let k = -1; k <= HORIZON_DAYS; k++) {
    const date = addDays(today, k);
    for (const [start, end] of dayIntervals(schedule, exceptions, date)) {
      raw.push([fromKolkata(date, start), fromKolkata(date, end)]);
    }
  }
  raw.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const interval of raw) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1]) last[1] = Math.max(last[1], interval[1]);
    else merged.push([...interval]);
  }
  return merged;
}
