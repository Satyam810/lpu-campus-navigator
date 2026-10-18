import { afterEach, describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../../tests/fixtures/campus/fixture-campus';
import type { Closure, Schedule, ScheduleException } from '../pack/schema';
import { getHoursStatus, STALE_AFTER_DAYS, toKolkata } from './hours';

// Fixture "office hours": Mon–Fri 09:00–17:00, Sat 09:00–13:00, closed Sunday,
// holiday on Monday 2026-11-02. All times below are India time (IST = UTC+05:30).
const pack = fixtureCampus();
const office = pack.schedules.find((s) => s.id === 's-weekday')!;
const holiday = pack.scheduleExceptions;

/** "2026-10-19 10:00" India time -> Date */
const ist = (local: string) => new Date(`${local.replace(' ', 'T')}:00+05:30`);

const status = (now: string, overrides: Partial<Parameters<typeof getHoursStatus>[0]> = {}) =>
  getHoursStatus({
    schedule: office,
    exceptions: holiday,
    closures: [],
    now: ist(now),
    ...overrides,
  });

const schedule = (patch: Partial<Schedule>): Schedule => ({ ...office, ...patch });

describe('toKolkata', () => {
  it('converts an instant to India date, weekday and minute', () => {
    // 20:00 UTC on Sunday 18 Oct is 01:30 on Monday 19 Oct in India.
    expect(toKolkata(new Date('2026-10-18T20:00:00Z'))).toEqual({
      date: '2026-10-19',
      weekday: 'mon',
      minute: 90,
    });
  });
});

describe('weekly schedule', () => {
  it('open during hours, with the closing time as the next change', () => {
    expect(status('2026-10-19 10:00')).toMatchObject({
      state: 'open',
      reliable: true,
      basis: 'schedule',
      nextChange: ist('2026-10-19 17:00'),
    });
  });

  it('closed before opening, with the opening time as the next change', () => {
    expect(status('2026-10-19 08:00')).toMatchObject({
      state: 'closed',
      nextChange: ist('2026-10-19 09:00'),
    });
  });

  it('opening minute counts as open, closing minute as closed', () => {
    expect(status('2026-10-19 09:00').state).toBe('open');
    expect(status('2026-10-19 17:00').state).toBe('closed');
  });

  it('closed all Sunday; reopens Monday morning', () => {
    expect(status('2026-10-18 12:00')).toMatchObject({
      state: 'closed',
      nextChange: ist('2026-10-19 09:00'),
    });
  });

  it('shorter Saturday hours', () => {
    expect(status('2026-10-24 12:00').state).toBe('open');
    expect(status('2026-10-24 14:00')).toMatchObject({
      state: 'closed',
      nextChange: ist('2026-10-26 09:00'),
    });
  });

  it('handles the India date rolling over before UTC does', () => {
    expect(
      getHoursStatus({
        schedule: office,
        exceptions: [],
        closures: [],
        now: new Date('2026-10-18T20:00:00Z'),
      }),
    ).toMatchObject({
      state: 'closed',
      nextChange: ist('2026-10-19 09:00'),
    });
  });

  it('hours that run past midnight', () => {
    const late = schedule({ weekly: { fri: [['22:00', '02:00']] } });
    expect(status('2026-10-23 23:00', { schedule: late, exceptions: [] }).state).toBe('open');
    expect(status('2026-10-24 01:30', { schedule: late, exceptions: [] })).toMatchObject({
      state: 'open',
      nextChange: ist('2026-10-24 02:00'),
    });
    expect(status('2026-10-24 02:30', { schedule: late, exceptions: [] }).state).toBe('closed');
  });

  it('open around the clock: no next change', () => {
    const always = schedule({
      weekly: Object.fromEntries(
        (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((d) => [
          d,
          [['00:00', '24:00']],
        ]),
      ),
    });
    const result = status('2026-10-19 03:00', { schedule: always, exceptions: [] });
    expect(result.state).toBe('open');
    expect(result.nextChange).toBeUndefined();
  });

  it('never open in the coming week: closed with no next change', () => {
    const never = schedule({ weekly: {} });
    const result = status('2026-10-19 10:00', { schedule: never, exceptions: [] });
    expect(result.state).toBe('closed');
    expect(result.nextChange).toBeUndefined();
  });
});

describe('exceptions (holidays, special days)', () => {
  it('closed on a holiday, with the reason', () => {
    expect(status('2026-11-02 10:00')).toMatchObject({
      state: 'closed',
      basis: 'exception',
      exceptionReason: 'Fixture holiday',
      nextChange: ist('2026-11-03 09:00'),
    });
  });

  it('special hours replace the normal hours that day', () => {
    const special: ScheduleException[] = [
      {
        scheduleId: 's-weekday',
        dateFrom: '2026-10-20',
        dateTo: '2026-10-20',
        kind: 'special_hours',
        hours: [['10:00', '12:00']],
        reason: 'Fixture exam day',
      },
    ];
    expect(status('2026-10-20 09:30', { exceptions: special }).state).toBe('closed');
    expect(status('2026-10-20 11:00', { exceptions: special })).toMatchObject({
      state: 'open',
      basis: 'exception',
      nextChange: ist('2026-10-20 12:00'),
    });
  });

  it('an "open" exception without hours means open all day', () => {
    const open: ScheduleException[] = [
      {
        scheduleId: 's-weekday',
        dateFrom: '2026-10-25',
        dateTo: '2026-10-25',
        kind: 'open',
        reason: 'Fixture open day',
      },
    ];
    expect(status('2026-10-25 20:00', { exceptions: open }).state).toBe('open');
  });

  it('multi-day exceptions cover every day in the range', () => {
    const vacation: ScheduleException[] = [
      {
        scheduleId: 's-weekday',
        dateFrom: '2026-12-24',
        dateTo: '2026-12-31',
        kind: 'closed',
        reason: 'Fixture vacation',
      },
    ];
    expect(status('2026-12-28 10:00', { exceptions: vacation }).state).toBe('closed');
    expect(status('2027-01-01 10:00', { exceptions: vacation }).state).toBe('open');
  });

  it('ignores exceptions that belong to other schedules', () => {
    const other: ScheduleException[] = [{ ...holiday[0]!, scheduleId: 's-food' }];
    expect(status('2026-11-02 10:00', { exceptions: other }).state).toBe('open');
  });
});

describe('reliability (spec §10: unverified hours never block a route)', () => {
  it('field-verified and recent: reliable', () => {
    expect(status('2026-10-19 10:00')).toMatchObject({ reliable: true, verification: 'verified' });
  });

  it('unverified: answer given but not reliable', () => {
    const s = schedule({ verificationStatus: 'unverified', dataSource: 'osm' });
    delete s.verifiedAt;
    expect(status('2026-10-19 10:00', { schedule: s })).toMatchObject({
      state: 'open',
      reliable: false,
      verification: 'unverified',
    });
  });

  it(`not re-checked for more than ${STALE_AFTER_DAYS} days: stale, not reliable`, () => {
    const s = schedule({ verifiedAt: '2026-01-01T00:00:00Z' });
    expect(status('2026-10-19 10:00', { schedule: s })).toMatchObject({
      reliable: false,
      verification: 'stale',
    });
  });

  it('disputed: not reliable', () => {
    const s = schedule({ verificationStatus: 'disputed' });
    expect(status('2026-10-19 10:00', { schedule: s })).toMatchObject({
      reliable: false,
      verification: 'disputed',
    });
  });

  it('university-sourced without a field check: reliable', () => {
    const s = schedule({ verificationStatus: 'unverified', dataSource: 'university' });
    delete s.verifiedAt;
    expect(status('2026-10-19 10:00', { schedule: s })).toMatchObject({
      reliable: true,
      verification: 'verified',
    });
  });

  it('no schedule at all: unknown, not reliable', () => {
    expect(status('2026-10-19 10:00', { schedule: undefined })).toEqual({
      state: 'unknown',
      reliable: false,
      basis: 'no_schedule',
      verification: 'unverified',
    });
  });
});

describe('closures', () => {
  const closure = (patch: Partial<Closure>): Closure => ({
    id: 'c-1',
    targetType: 'building',
    targetId: 'b-1',
    startsAt: '2026-10-19T00:00:00+05:30',
    endsAt: '2026-10-21T00:00:00+05:30',
    reason: 'Fixture renovation',
    reliability: 'confirmed',
    ...patch,
  });

  it('a confirmed closure closes it reliably, even if the schedule says open', () => {
    expect(status('2026-10-19 10:00', { closures: [closure({})] })).toMatchObject({
      state: 'closed',
      reliable: true,
      basis: 'closure',
      closureReason: 'Fixture renovation',
      nextChange: ist('2026-10-21 00:00'),
    });
  });

  it('a confirmed closure with no end date has no next change', () => {
    const open = closure({});
    delete open.endsAt;
    expect(status('2026-10-19 10:00', { closures: [open] }).nextChange).toBeUndefined();
  });

  it('closes something even without a schedule', () => {
    expect(status('2026-10-19 10:00', { schedule: undefined, closures: [closure({})] }).state).toBe(
      'closed',
    );
  });

  it('ignores closures that ended or have not started', () => {
    const ended = closure({ startsAt: '2026-10-01T00:00:00Z', endsAt: '2026-10-02T00:00:00Z' });
    const future = closure({ startsAt: '2026-11-01T00:00:00Z' });
    expect(status('2026-10-19 10:00', { closures: [ended, future] }).state).toBe('open');
  });

  it('a reported (unconfirmed) closure only warns', () => {
    expect(
      status('2026-10-19 10:00', { closures: [closure({ reliability: 'reported' })] }),
    ).toMatchObject({
      state: 'open',
      basis: 'schedule',
      reportedClosure: 'Fixture renovation',
    });
  });
});

describe('host timezone never changes the answer', () => {
  const original = process.env.TZ;
  afterEach(() => {
    process.env.TZ = original;
  });

  it.each(['UTC', 'America/Los_Angeles', 'Asia/Kolkata', 'Pacific/Kiritimati', 'Europe/London'])(
    'same result when the device is set to %s',
    (zone) => {
      process.env.TZ = zone;
      expect(status('2026-10-19 10:00')).toMatchObject({
        state: 'open',
        nextChange: ist('2026-10-19 17:00'),
      });
      expect(status('2026-10-18 23:59').state).toBe('closed');
      // Weekend checks: a wrong weekday is visible here (weekdays all share the same hours).
      expect(status('2026-10-24 12:00').state).toBe('open'); // Saturday
      expect(status('2026-10-25 12:00').state).toBe('closed'); // Sunday
      expect(status('2026-10-24 00:30').state).toBe('closed'); // Saturday just after midnight
      expect(toKolkata(new Date('2026-10-18T20:00:00Z')).date).toBe('2026-10-19');
    },
  );

  it('the timezone switch really takes effect in this test runner', () => {
    process.env.TZ = 'UTC';
    const utc = new Date(2026, 0, 1).getTimezoneOffset();
    process.env.TZ = 'America/Los_Angeles';
    expect(new Date(2026, 0, 1).getTimezoneOffset()).not.toBe(utc);
  });
});
