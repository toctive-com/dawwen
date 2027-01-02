// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  dueNudgeRun,
  nextNudgeRunAt,
  type NudgeClock,
  nudgeClockMoved,
  nudgeClockOf,
  type NudgeSchedule,
  outOfHolds,
} from './nudge-schedule.js';

const at = (iso: string) => new Date(iso);
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const NO_FRIDAY = [0, 1, 2, 3, 4, 6];
const plain: NudgeClock = { zone: 'Africa/Cairo', work_days: EVERY_DAY, holds: null };
/** The defaults with religious features on: 15 min after each adhan, Jumu'ah Dhuhr − 30 → Dhuhr + 60, in Cairo. */
const religious = nudgeClockOf({ religious_features_enabled: true });

// Cairo prayer times used below (Egyptian method, Cairo centroid), in UTC:
// Tuesday 5 January 2027: Dhuhr 10:00, Asr 12:50. A city's centroid has two decimals (D-042). Friday 8 January 2027: Dhuhr 10:02.
// Cairo is UTC+2 in winter, UTC+3 from Friday 30 April 2027 01:00 to Thursday 28 October 2027 24:00.

describe('the clock of a settings row', () => {
  test('no row: Cairo, every day, no holds', () => {
    expect(nudgeClockOf(null)).toEqual(plain);
    expect(nudgeClockOf({ timezone: 'Mars/Olympus' })).toEqual(plain);
  });

  test('religious features on: prayer and Jumuah holds, in Cairo without a city', () => {
    expect(religious.holds).toEqual({
      location: { latitude: 30.0444, longitude: 31.2357 },
      method: 'egyptian',
      quiet_min: 15,
      jumuah_min: 60,
    });
  });

  test('the master switch off, or not answered: no holds and no prayer time (D-038)', () => {
    expect(nudgeClockOf({ religious_features_enabled: false }).holds).toBeNull();
    expect(nudgeClockOf({ religious_features_enabled: null }).holds).toBeNull();
  });

  test('each feature on its own: prayer anchors off keeps Jumuah, both off hold nothing', () => {
    const features = (prayer_anchors: boolean, jumuah_block: boolean) =>
      nudgeClockOf({
        religious_features_enabled: true,
        religious_prefs: { features: { prayer_anchors, jumuah_block } },
      }).holds;
    expect(features(false, true)).toMatchObject({ quiet_min: null, jumuah_min: 60 });
    expect(features(true, false)).toMatchObject({ quiet_min: 15, jumuah_min: null });
    expect(features(false, false)).toBeNull();
  });

  test('the city, the zone and the work days of the row', () => {
    expect(
      nudgeClockOf({
        timezone: 'Asia/Dubai',
        religious_features_enabled: true,
        location_lat: 25.2,
        location_lng: 55.27,
        time_prefs: { work_days: [4, 0, 1, 2, 3] },
      }),
    ).toMatchObject({
      zone: 'Asia/Dubai',
      work_days: [0, 1, 2, 3, 4],
      holds: { location: { latitude: 25.2, longitude: 55.27 } },
    });
  });
});

describe('whether a settings change moves the runs', () => {
  test('a new row, the zone, the city, the switch, the work days and the prayer minutes do', () => {
    expect(nudgeClockMoved(null, { locale: 'ar' } as never)).toBe(true);
    expect(nudgeClockMoved({ timezone: 'Africa/Cairo' }, { timezone: 'Asia/Dubai' })).toBe(true);
    expect(nudgeClockMoved({ location_lat: 30 }, { location_lat: 25 })).toBe(true);
    expect(
      nudgeClockMoved({ religious_features_enabled: null }, { religious_features_enabled: true }),
    ).toBe(true);
    expect(nudgeClockMoved({ time_prefs: {} }, { time_prefs: { work_days: NO_FRIDAY } })).toBe(
      true,
    );
    // Changed while the master switch, which is not part of the change, is on.
    expect(
      nudgeClockMoved({ religious_prefs: {} }, { religious_prefs: { prayer_quiet_min: 20 } }),
    ).toBe(true);
  });

  test('other columns and other fields do not', () => {
    expect(nudgeClockMoved({ locale: 'ar' } as never, { locale: 'en' } as never)).toBe(false);
    expect(nudgeClockMoved({ time_prefs: {} }, { time_prefs: { week_start: 0 } })).toBe(false);
    expect(
      nudgeClockMoved({ time_prefs: { work_days: [1, 0] } }, { time_prefs: { work_days: [0, 1] } }),
    ).toBe(false);
    expect(
      nudgeClockMoved({ religious_prefs: {} }, { religious_prefs: { ramadan_mode: 'on' } }),
    ).toBe(false);
  });
});

describe('work days (D-097)', () => {
  const nine = { kind: 'daily', at: '09:00', days: 'work_days' } as const;
  const weekdays: NudgeClock = { ...plain, work_days: NO_FRIDAY };

  test('every day by default', () => {
    // Thursday 7 January after 09:00 → Friday 8 January 09:00.
    expect(nextNudgeRunAt(nine, at('2027-01-07T08:00:00Z'), plain)).toEqual(
      at('2027-01-08T07:00:00Z'),
    );
  });

  test('a day removed from the work days is skipped', () => {
    expect(nextNudgeRunAt(nine, at('2027-01-07T08:00:00Z'), weekdays)).toEqual(
      at('2027-01-09T07:00:00Z'),
    );
  });

  test('a schedule without days runs on every day, whatever the work days', () => {
    expect(
      nextNudgeRunAt({ kind: 'daily', at: '09:00' }, at('2027-01-07T08:00:00Z'), weekdays),
    ).toEqual(at('2027-01-08T07:00:00Z'));
  });

  test('fixed weekdays, and no day at all', () => {
    const sundays: NudgeSchedule = { kind: 'daily', at: '09:00', days: [0] };
    expect(nextNudgeRunAt(sundays, at('2027-01-05T08:00:00Z'), plain)).toEqual(
      at('2027-01-10T07:00:00Z'),
    );
    expect(nextNudgeRunAt({ ...sundays, days: [] }, at('2027-01-05T08:00:00Z'), plain)).toBeNull();
  });

  test('an interval jumps from the last point before the day off to the first one after it', () => {
    const hourly = { kind: 'interval', minutes: 60, days: 'work_days' } as const;
    // Thursday 7 January 23:30 Cairo; Friday is off, so Saturday 00:00 Cairo (Friday 22:00 UTC).
    expect(nextNudgeRunAt(hourly, at('2027-01-07T21:30:00Z'), weekdays)).toEqual(
      at('2027-01-08T22:00:00Z'),
    );
  });
});

describe('prayer holds', () => {
  const noon = { kind: 'daily', at: '12:05' } as const;

  test('a run inside the quiet minutes after the adhan moves to their end', () => {
    // 12:05 Cairo = 10:05 UTC, 5 min after Dhuhr: held until 10:15.
    expect(nextNudgeRunAt(noon, at('2027-01-05T06:00:00Z'), religious)).toEqual(
      at('2027-01-05T10:15:00Z'),
    );
  });

  test('with the master switch off, the run keeps its time (AC 1a)', () => {
    expect(nextNudgeRunAt(noon, at('2027-01-05T06:00:00Z'), plain)).toEqual(
      at('2027-01-05T10:05:00Z'),
    );
  });

  test('asked between the time and the end of its hold, the held run is still to come', () => {
    expect(nextNudgeRunAt(noon, at('2027-01-05T10:10:00Z'), religious)).toEqual(
      at('2027-01-05T10:15:00Z'),
    );
    // The next day's Dhuhr is a minute later (10:01 UTC).
    expect(nextNudgeRunAt(noon, at('2027-01-05T10:15:00Z'), religious)).toEqual(
      at('2027-01-06T10:16:00Z'),
    );
  });

  test('the end of a hold is not held: a run at adhan + quiet minutes keeps its time', () => {
    expect(outOfHolds(at('2027-01-05T10:15:00Z'), religious)).toEqual(at('2027-01-05T10:15:00Z'));
    expect(outOfHolds(at('2027-01-05T09:59:59Z'), religious)).toEqual(at('2027-01-05T09:59:59Z'));
  });

  test('Friday: the Jumuah block from Dhuhr − 30 to Dhuhr + 60 holds a run, also with a longer quiet', () => {
    // Friday 8 January, Dhuhr 10:02 UTC: block 09:32–11:02.
    const beforeDhuhr = { kind: 'daily', at: '11:45' } as const;
    expect(nextNudgeRunAt(beforeDhuhr, at('2027-01-08T06:00:00Z'), religious)).toEqual(
      at('2027-01-08T11:02:00Z'),
    );
    // On Tuesday the same time is free.
    expect(nextNudgeRunAt(beforeDhuhr, at('2027-01-05T06:00:00Z'), religious)).toEqual(
      at('2027-01-05T09:45:00Z'),
    );
    const onlyJumuah = nudgeClockOf({
      religious_features_enabled: true,
      religious_prefs: { features: { prayer_anchors: false } },
    });
    expect(nextNudgeRunAt(noon, at('2027-01-05T06:00:00Z'), onlyJumuah)).toEqual(
      at('2027-01-05T10:05:00Z'),
    );
  });

  test('chained holds: a block that ends inside another hold moves on to its end', () => {
    const long = nudgeClockOf({
      religious_features_enabled: true,
      religious_prefs: { jumuah_block_min: 15, prayer_quiet_min: 30 },
    });
    // Friday: the Jumuah block ends at Dhuhr + 15, Dhuhr's quiet at Dhuhr + 30 (10:32 UTC).
    expect(outOfHolds(at('2027-01-08T09:40:00Z'), long)).toEqual(at('2027-01-08T10:32:00Z'));
  });

  test('an hourly run: the point in the block moves to its end, the next one is on the grid', () => {
    const hourly = { kind: 'interval', minutes: 60 } as const;
    const held = nextNudgeRunAt(hourly, at('2027-01-08T09:30:00Z'), religious);
    expect(held).toEqual(at('2027-01-08T11:02:00Z'));
    expect(nextNudgeRunAt(hourly, held ?? at('1970-01-01T00:00:00Z'), religious)).toEqual(
      at('2027-01-08T12:00:00Z'),
    );
  });

  test('the prayer times of the user’s city', () => {
    const dubai = nudgeClockOf({
      timezone: 'Asia/Dubai',
      religious_features_enabled: true,
      location_lat: 25.2,
      location_lng: 55.27,
    });
    // Cairo's Dhuhr (10:00 UTC) is no hold in Dubai, whose Dhuhr is about 08:30 UTC.
    expect(outOfHolds(at('2027-01-05T10:05:00Z'), dubai)).toEqual(at('2027-01-05T10:05:00Z'));
    expect(outOfHolds(at('2027-01-05T08:35:00Z'), dubai) > at('2027-01-05T08:35:00Z')).toBe(true);
  });
});

describe('summer time in Cairo', () => {
  const nine = { kind: 'daily', at: '09:00' } as const;

  test('the same wall time is an hour earlier in UTC from the last Friday of April', () => {
    expect(nextNudgeRunAt(nine, at('2027-04-29T08:00:00Z'), plain)).toEqual(
      at('2027-04-30T06:00:00Z'),
    );
    expect(nextNudgeRunAt(nine, at('2027-04-28T08:00:00Z'), plain)).toEqual(
      at('2027-04-29T07:00:00Z'),
    );
  });

  test('a time the clocks skip (00:30 on 30 April) runs at the end of the gap, once', () => {
    const skipped = { kind: 'daily', at: '00:30' } as const;
    const first = nextNudgeRunAt(skipped, at('2027-04-29T12:00:00Z'), plain);
    expect(first).toEqual(at('2027-04-29T22:00:00Z'));
    expect(nextNudgeRunAt(skipped, first ?? at('1970-01-01T00:00:00Z'), plain)).toEqual(
      at('2027-04-30T21:30:00Z'),
    );
  });

  test('a time the clocks repeat (23:30 on 28 October) runs once, the first time', () => {
    const repeated = { kind: 'daily', at: '23:30' } as const;
    const first = nextNudgeRunAt(repeated, at('2027-10-28T12:00:00Z'), plain);
    expect(first).toEqual(at('2027-10-28T20:30:00Z'));
    // Asked during the repeated hour, the repeat is not a second run.
    expect(nextNudgeRunAt(repeated, at('2027-10-28T21:15:00Z'), plain)).toEqual(
      at('2027-10-29T21:30:00Z'),
    );
  });

  test('an interval keeps its UTC grid; a skipped day off begins at the first minute after the gap', () => {
    const hourly = { kind: 'interval', minutes: 60, days: 'work_days' } as const;
    expect(
      nextNudgeRunAt({ ...hourly, days: undefined }, at('2027-04-29T21:30:00Z'), plain),
    ).toEqual(at('2027-04-29T22:00:00Z'));
    // Friday 30 April is off: from Thursday 23:30 to Saturday 00:00 in summer time (21:00 UTC).
    const weekdays = { ...plain, work_days: NO_FRIDAY };
    expect(nextNudgeRunAt(hourly, at('2027-04-29T21:30:00Z'), weekdays)).toEqual(
      at('2027-04-30T21:00:00Z'),
    );
  });

  test('prayer holds follow the offset of the day', () => {
    // Friday 30 April: Dhuhr 09:52 UTC (12:52 summer time); the block runs 09:22–10:52 UTC.
    const lunch = { kind: 'daily', at: '12:30' } as const;
    expect(nextNudgeRunAt(lunch, at('2027-04-30T06:00:00Z'), religious)).toEqual(
      at('2027-04-30T10:52:00Z'),
    );
  });
});

describe('the occurrence a late run fires for', () => {
  const grace = 120 * 60_000;
  const hourly = { kind: 'interval', minutes: 60 } as const;
  const eight = { kind: 'daily', at: '08:00' } as const;

  test('on time: the stored time', () => {
    expect(
      dueNudgeRun(hourly, at('2027-01-05T08:00:00Z'), at('2027-01-05T08:00:30Z'), grace, plain),
    ).toEqual(at('2027-01-05T08:00:00Z'));
  });

  test('after an outage: once, for the latest occurrence within the grace', () => {
    expect(
      dueNudgeRun(hourly, at('2027-01-05T03:00:00Z'), at('2027-01-05T08:30:00Z'), grace, plain),
    ).toEqual(at('2027-01-05T08:00:00Z'));
    expect(
      dueNudgeRun(eight, at('2027-01-01T06:00:00Z'), at('2027-01-02T07:00:00Z'), grace, plain),
    ).toEqual(at('2027-01-02T06:00:00Z'));
  });

  test('none when every missed occurrence is older than the grace', () => {
    expect(
      dueNudgeRun(eight, at('2027-01-01T06:00:00Z'), at('2027-01-02T09:00:00Z'), grace, plain),
    ).toBeUndefined();
  });

  test('a held occurrence counts at the end of its hold', () => {
    const noon = { kind: 'daily', at: '12:05' } as const;
    expect(
      dueNudgeRun(noon, at('2027-01-04T10:15:00Z'), at('2027-01-05T10:20:00Z'), grace, religious),
    ).toEqual(at('2027-01-05T10:15:00Z'));
  });

  test('a day off has no occurrence to catch up', () => {
    const weekdays = { ...plain, work_days: NO_FRIDAY };
    const daily = { ...eight, days: 'work_days' } as const;
    // Stored for Thursday, the worker is back on Friday 08:30: nothing on Friday, Thursday is past the grace.
    expect(
      dueNudgeRun(daily, at('2027-01-07T06:00:00Z'), at('2027-01-08T06:30:00Z'), grace, weekdays),
    ).toBeUndefined();
  });
});

describe('zones', () => {
  const inZone = (zone: string): NudgeClock => ({ ...plain, zone });

  test('an interval falls on a grid from the epoch: hourly is on the hour, whatever the zone', () => {
    const hourly = { kind: 'interval', minutes: 60 } as const;
    for (const zone of ['Africa/Cairo', 'Asia/Kolkata']) {
      expect(nextNudgeRunAt(hourly, at('2027-01-05T08:20:00Z'), inZone(zone))).toEqual(
        at('2027-01-05T09:00:00Z'),
      );
    }
  });

  test('strictly after the time it is asked from', () => {
    const quarter = { kind: 'interval', minutes: 15 } as const;
    expect(nextNudgeRunAt(quarter, at('2027-01-05T08:15:00Z'), inZone('UTC'))).toEqual(
      at('2027-01-05T08:30:00Z'),
    );
    expect(nextNudgeRunAt(quarter, at('2027-01-05T08:14:59.999Z'), inZone('UTC'))).toEqual(
      at('2027-01-05T08:15:00Z'),
    );
    const nine = { kind: 'daily', at: '09:00' } as const;
    expect(nextNudgeRunAt(nine, at('2027-01-05T07:00:00Z'), plain)).toEqual(
      at('2027-01-06T07:00:00Z'),
    );
  });

  test('the local day decides, not the UTC day', () => {
    const nine = { kind: 'daily', at: '09:00' } as const;
    // 23:30 UTC on the 5th is already 01:30 on the 6th in Cairo.
    expect(nextNudgeRunAt(nine, at('2027-01-05T23:30:00Z'), plain)).toEqual(
      at('2027-01-06T07:00:00Z'),
    );
    // 20:00 UTC on the 5th is still the 5th in Los Angeles (12:00), past its 09:00.
    expect(nextNudgeRunAt(nine, at('2027-01-05T20:00:00Z'), inZone('America/Los_Angeles'))).toEqual(
      at('2027-01-06T17:00:00Z'),
    );
  });

  test('a time the clocks repeat in London runs once', () => {
    // London repeats 01:00–02:00 on 31 October 2027; 01:30 is first at 00:30 UTC.
    const repeated = { kind: 'daily', at: '01:30' } as const;
    const london = inZone('Europe/London');
    const first = nextNudgeRunAt(repeated, at('2027-10-30T12:00:00Z'), london);
    expect(first).toEqual(at('2027-10-31T00:30:00Z'));
    expect(nextNudgeRunAt(repeated, first ?? at('1970-01-01T00:00:00Z'), london)).toEqual(
      at('2027-11-01T01:30:00Z'),
    );
  });
});

describe('a zone far from the city of the prayer times', () => {
  // Cairo's Fajr on Wednesday 6 January 2027 is 03:20 UTC: still the 5th in New York (22:20) and Honolulu (17:20).
  const west = (zone: string) => nudgeClockOf({ timezone: zone, religious_features_enabled: true });

  test.each(['America/New_York', 'Pacific/Honolulu'])(
    '%s: a hold of the city’s next day holds the zone’s evening',
    (zone) => {
      expect(outOfHolds(at('2027-01-06T03:25:00Z'), west(zone))).toEqual(
        at('2027-01-06T03:35:00Z'),
      );
      expect(
        nextNudgeRunAt({ kind: 'interval', minutes: 5 }, at('2027-01-06T03:17:00Z'), west(zone)),
      ).toEqual(at('2027-01-06T03:35:00Z'));
    },
  );

  test('a zone east of the city: the city’s previous day holds the zone’s morning', () => {
    // Cairo's Isha on 5 January is 16:32 UTC: already the 6th in Kiritimati (UTC+14, 06:32).
    const east = nudgeClockOf({ timezone: 'Pacific/Kiritimati', religious_features_enabled: true });
    expect(outOfHolds(at('2027-01-05T16:40:00Z'), east)).toEqual(at('2027-01-05T16:47:00Z'));
  });
});
