// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { occurrenceToRun } from './evaluate.js';
import { lastRunAt, nextRunAt } from './schedule.js';

const at = (iso: string) => new Date(iso);

describe('interval', () => {
  test('falls on a grid from the epoch: hourly is on the hour, whatever the zone', () => {
    const hourly = { kind: 'interval', minutes: 60 } as const;
    expect(nextRunAt(hourly, at('2027-01-05T08:20:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-05T09:00:00Z'),
    );
    expect(nextRunAt(hourly, at('2027-01-05T08:20:00Z'), 'Asia/Kolkata')).toEqual(
      at('2027-01-05T09:00:00Z'),
    );
  });

  test('is strictly after the time it is asked from', () => {
    const quarter = { kind: 'interval', minutes: 15 } as const;
    expect(nextRunAt(quarter, at('2027-01-05T08:15:00Z'), 'UTC')).toEqual(
      at('2027-01-05T08:30:00Z'),
    );
    expect(nextRunAt(quarter, at('2027-01-05T08:14:59.999Z'), 'UTC')).toEqual(
      at('2027-01-05T08:15:00Z'),
    );
  });
});

describe('daily', () => {
  const nine = { kind: 'daily', at: '09:00' } as const;

  test('today at the wall time of the user, in UTC', () => {
    // Cairo is UTC+2 in winter.
    expect(nextRunAt(nine, at('2027-01-05T05:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-05T07:00:00Z'),
    );
  });

  test('tomorrow once today’s time has passed, or is now', () => {
    expect(nextRunAt(nine, at('2027-01-05T07:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-06T07:00:00Z'),
    );
    expect(nextRunAt(nine, at('2027-01-05T21:59:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-06T07:00:00Z'),
    );
  });

  test('the local day decides, not the UTC day', () => {
    // 23:30 UTC on the 5th is already 01:30 on the 6th in Cairo.
    expect(nextRunAt(nine, at('2027-01-05T23:30:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-06T07:00:00Z'),
    );
    // 20:00 UTC on the 5th is still the 5th in Los Angeles (12:00), past its 09:00.
    expect(nextRunAt(nine, at('2027-01-05T20:00:00Z'), 'America/Los_Angeles')).toEqual(
      at('2027-01-06T17:00:00Z'),
    );
  });

  test('follows the clock change: the same wall time is an hour earlier in UTC in summer', () => {
    // Cairo moves to UTC+3 on the last Friday of April (30 April 2027).
    expect(nextRunAt(nine, at('2027-04-29T08:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-04-30T06:00:00Z'),
    );
  });

  test('a time the clocks skip moves to the end of the gap', () => {
    // 00:30 does not exist in Cairo on 30 April 2027: the clocks go from 00:00 to 01:00 (UTC 22:00).
    const skipped = { kind: 'daily', at: '00:30' } as const;
    expect(nextRunAt(skipped, at('2027-04-29T12:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-04-29T22:00:00Z'),
    );
  });

  test('a time the clocks repeat runs once', () => {
    // London repeats 01:00–02:00 on 31 October 2027; 01:30 is first at 00:30 UTC.
    const repeated = { kind: 'daily', at: '01:30' } as const;
    const first = nextRunAt(repeated, at('2027-10-30T12:00:00Z'), 'Europe/London');
    expect(first).toEqual(at('2027-10-31T00:30:00Z'));
    expect(nextRunAt(repeated, first, 'Europe/London')).toEqual(at('2027-11-01T01:30:00Z'));
  });
});

describe('lastRunAt', () => {
  test('interval: the grid point at or before the time', () => {
    const hourly = { kind: 'interval', minutes: 60 } as const;
    expect(lastRunAt(hourly, at('2027-01-05T08:20:00Z'), 'UTC')).toEqual(
      at('2027-01-05T08:00:00Z'),
    );
    expect(lastRunAt(hourly, at('2027-01-05T08:00:00Z'), 'UTC')).toEqual(
      at('2027-01-05T08:00:00Z'),
    );
  });

  test('daily: today once its time has come, else yesterday, by the local day', () => {
    const eight = { kind: 'daily', at: '08:00' } as const;
    expect(lastRunAt(eight, at('2027-01-02T07:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-02T06:00:00Z'),
    );
    expect(lastRunAt(eight, at('2027-01-02T05:59:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-01-01T06:00:00Z'),
    );
  });

  test('daily across the clock change: the same wall time, an hour earlier in UTC', () => {
    const eight = { kind: 'daily', at: '08:00' } as const;
    // Cairo is UTC+3 from 30 April 2027.
    expect(lastRunAt(eight, at('2027-04-30T06:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-04-30T05:00:00Z'),
    );
    // A skipped 00:30 counts at the end of the gap (01:00 local = 22:00 UTC).
    const skipped = { kind: 'daily', at: '00:30' } as const;
    expect(lastRunAt(skipped, at('2027-04-29T23:00:00Z'), 'Africa/Cairo')).toEqual(
      at('2027-04-29T22:00:00Z'),
    );
  });
});

describe('the occurrence a late run fires for', () => {
  const grace = 120 * 60_000;

  test('the later of the stored and the latest time, within grace', () => {
    expect(
      occurrenceToRun(
        at('2027-01-05T07:00:00Z'),
        at('2027-01-05T08:00:00Z'),
        at('2027-01-05T08:30:00Z'),
        grace,
      ),
    ).toEqual(at('2027-01-05T08:00:00Z'));
    expect(
      occurrenceToRun(
        at('2027-01-05T07:30:00Z'),
        at('2027-01-05T07:00:00Z'),
        at('2027-01-05T08:30:00Z'),
        grace,
      ),
    ).toEqual(at('2027-01-05T07:30:00Z'));
  });

  test('after a long outage, the latest missed time when it is within grace', () => {
    // Daily 08:00 Cairo due on 1 January, worker back an hour after 08:00 on 2 January.
    const daily = { kind: 'daily', at: '08:00' } as const;
    const now = at('2027-01-02T07:00:00Z');
    const latest = lastRunAt(daily, now, 'Africa/Cairo');
    expect(occurrenceToRun(at('2027-01-01T06:00:00Z'), latest, now, grace)).toEqual(
      at('2027-01-02T06:00:00Z'),
    );
  });

  test('none when every missed time is older than the grace', () => {
    expect(
      occurrenceToRun(
        at('2027-01-01T06:00:00Z'),
        at('2027-01-02T06:00:00Z'),
        at('2027-01-02T09:00:00Z'),
        grace,
      ),
    ).toBeUndefined();
  });
});
