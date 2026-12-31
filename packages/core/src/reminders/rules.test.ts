// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { anchorToInstant } from '../time/anchor.js';
import { CAIRO, type PrayerLocation, prayerTimesAt } from '../time/prayer.js';
import { addDays, isoDate, type LocalDate, toLocal } from '../time/zone.js';
import {
  anchorDayOf,
  anchorSpecOf,
  effectiveFireAt,
  evaluateReminder,
  recomputeFireAt,
  type ReminderClock,
  reminderDedupeKey,
  type ReminderItem,
  type SnoozeClock,
  snoozeUntil,
} from './rules.js';

const ZONE = 'Africa/Cairo';
const ASWAN: PrayerLocation = { latitude: 24.0889, longitude: 32.8998 };
const cairo: ReminderClock = { zone: ZONE, brief_time: '08:00', prayerTimes: prayerTimesAt(CAIRO) };
const aswan: ReminderClock = { ...cairo, prayerTimes: prayerTimesAt(ASWAN) };
const NOW = new Date('2026-12-19T10:00:00.000Z');

const exact = (due_at: string): ReminderItem => ({
  due_at,
  due_date: null,
  due_precision: 'exact',
});
const onDay = (
  due_date: string,
  due_precision: ReminderItem['due_precision'] = 'day',
): ReminderItem => ({
  due_at: null,
  due_date,
  due_precision,
});
const NO_DUE: ReminderItem = { due_at: null, due_date: null, due_precision: null };

const fire = (...args: Parameters<typeof evaluateReminder>) => {
  const result = evaluateReminder(...args);
  if (!result.ok) throw new Error(result.reason);
  return result.fire_at.toISOString();
};
const wall = (instant: string, zone = ZONE) => {
  const { year, month, day, hour, minute } = toLocal(new Date(instant), zone);
  return `${isoDate({ year, month, day })} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

/** A fixed LCG, so the property runs are the same every time (as in `time/relative.test.ts`). */
function lcg(seed: number) {
  let state = seed;
  return () => (state = (state * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
}

describe('evaluateReminder: rule to fire_at (F4.3 Behavior 4)', () => {
  test('absolute fires at its moment', () => {
    expect(
      fire(
        { rule: 'absolute', offset_min: null, anchor: null, fire_at: '2026-12-21T16:00:00+02:00' },
        NO_DUE,
        cairo,
        NOW,
      ),
    ).toBe('2026-12-21T14:00:00.000Z');
  });

  test('relative_to_due on an exact deadline: offset before due_at, none at it', () => {
    const item = exact('2026-12-21T15:00:00.000Z');
    expect(fire({ rule: 'relative_to_due', offset_min: 15, anchor: null }, item, cairo, NOW)).toBe(
      '2026-12-21T14:45:00.000Z',
    );
    expect(
      fire({ rule: 'relative_to_due', offset_min: null, anchor: null }, item, cairo, NOW),
    ).toBe('2026-12-21T15:00:00.000Z');
  });

  test('relative_to_due crosses midnight into the day before', () => {
    // Due 00:10 on 22 December in Cairo; an hour before is 23:10 on the 21st.
    expect(
      wall(
        fire(
          { rule: 'relative_to_due', offset_min: 60, anchor: null },
          exact('2026-12-21T22:10:00.000Z'),
          cairo,
          NOW,
        ),
      ),
    ).toBe('2026-12-21 23:10');
    const early = { ...cairo, brief_time: '00:15' };
    expect(
      wall(
        fire(
          { rule: 'relative_to_due', offset_min: 30, anchor: null },
          onDay('2026-12-22'),
          early,
          NOW,
        ),
      ),
    ).toBe('2026-12-21 23:45');
  });

  test('a day, week, month or fuzzy deadline reminds at brief_time on its day', () => {
    for (const precision of ['day', 'week', 'month', 'fuzzy'] as const) {
      expect(
        wall(
          fire(
            { rule: 'relative_to_due', offset_min: null, anchor: null },
            onDay('2026-12-25', precision),
            cairo,
            NOW,
          ),
        ),
      ).toBe('2026-12-25 08:00');
    }
  });

  test('without a due there is nothing to be before', () => {
    expect(
      evaluateReminder(
        { rule: 'relative_to_due', offset_min: 10, anchor: null },
        NO_DUE,
        cairo,
        NOW,
      ),
    ).toEqual({
      ok: false,
      reason: 'no_due',
    });
  });

  test('DST: a brief_time that spring skips fires at the next valid minute', () => {
    // Egypt moves from 00:00 to 01:00 on Friday 30 April 2027.
    const skipped = { ...cairo, brief_time: '00:30' };
    const at = fire(
      { rule: 'relative_to_due', offset_min: null, anchor: null },
      onDay('2027-04-30'),
      skipped,
      NOW,
    );
    expect(at).toBe('2027-04-29T22:00:00.000Z');
    expect(wall(at)).toBe('2027-04-30 01:00');
  });

  test('DST: a brief_time that autumn repeats fires once, at the first of the two', () => {
    // Egypt goes back from 24:00 to 23:00 at the end of Thursday 28 October 2027: 23:30 happens twice.
    const repeated = { ...cairo, brief_time: '23:30' };
    expect(
      fire(
        { rule: 'relative_to_due', offset_min: null, anchor: null },
        onDay('2027-10-28'),
        repeated,
        NOW,
      ),
    ).toBe('2027-10-28T20:30:00.000Z');
  });

  test('prayer anchors in Cairo and Aswan: the adhan of that place, moved by elapsed minutes', () => {
    const afterMaghrib = { rule: 'prayer_anchor', offset_min: 15, anchor: 'maghrib' } as const;
    const item = onDay('2026-12-21');
    // Maghrib on 21 December 2026: 16:59 in Cairo, 17:06 in Aswan (both UTC+2).
    expect(wall(fire(afterMaghrib, item, cairo, NOW))).toBe('2026-12-21 17:14');
    expect(wall(fire(afterMaghrib, item, aswan, NOW))).toBe('2026-12-21 17:21');
    // «قبل الفجر بساعتين»: two hours before Fajr (05:14), on the due day.
    const beforeFajr = { rule: 'prayer_anchor', offset_min: -120, anchor: 'fajr' } as const;
    expect(wall(fire(beforeFajr, item, cairo, NOW))).toBe('2026-12-21 03:14');
  });

  test('prayer anchors on the days the clocks move are elapsed time from the adhan', () => {
    const afterAsr = { rule: 'prayer_anchor', offset_min: 10, anchor: 'asr' } as const;
    // Asr on 30 April 2027, the first day of summer time, is 16:29 (UTC+3).
    expect(wall(fire(afterAsr, onDay('2027-04-30'), cairo, NOW))).toBe('2027-04-30 16:39');
    // A late «بعد العشا بساعتين» on 28 October 2027 lands in the repeated hour: once, by elapsed time.
    const lateIsha = { rule: 'prayer_anchor', offset_min: 330, anchor: 'isha' } as const;
    const at = fire(lateIsha, onDay('2027-10-28'), cairo, NOW);
    expect(new Date(at).getTime() - new Date('2027-10-28T16:30:00.000Z').getTime()).toBe(
      330 * 60_000,
    );
  });

  test('a prayer anchor without a day or a due is the next one from now', () => {
    // Now is 12:00 in Cairo on 19 December: today's Maghrib (16:58) has not passed, today's Fajr has.
    expect(
      wall(fire({ rule: 'prayer_anchor', offset_min: 0, anchor: 'maghrib' }, NO_DUE, cairo, NOW)),
    ).toBe('2026-12-19 16:58');
    expect(
      wall(fire({ rule: 'prayer_anchor', offset_min: 0, anchor: 'fajr' }, NO_DUE, cairo, NOW)),
    ).toBe('2026-12-20 05:13');
  });

  test('a given day of a prayer anchor wins over the due', () => {
    const timing = {
      rule: 'prayer_anchor',
      offset_min: 15,
      anchor: 'maghrib',
      on: { year: 2026, month: 12, day: 20 },
    } as const;
    expect(wall(fire(timing, onDay('2026-12-25'), cairo, NOW))).toBe('2026-12-20 17:14');
  });
});

describe('evaluateReminder properties', () => {
  test('property: relative_to_due on an exact deadline is due_at minus the offset, all year', () => {
    const random = lcg(7);
    const start = new Date('2026-01-01T00:00:00.000Z').getTime();
    for (let index = 0; index < 500; index += 1) {
      const due = new Date(start + Math.floor(random() * 730 * 1440) * 60_000);
      const offset = Math.floor(random() * 1441);
      const at = fire(
        { rule: 'relative_to_due', offset_min: offset, anchor: null },
        exact(due.toISOString()),
        cairo,
        NOW,
      );
      expect(due.getTime() - new Date(at).getTime()).toBe(offset * 60_000);
    }
  });

  test('property: a day deadline reminds on its own day at brief_time, or at the first minute after a skipped one', () => {
    const random = lcg(11);
    let day: LocalDate = { year: 2026, month: 1, day: 1 };
    for (let index = 0; index < 730; index += 1) {
      day = addDays(day, 1);
      const hour = Math.floor(random() * 24);
      const minute = Math.floor(random() * 60);
      const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      const at = fire(
        { rule: 'relative_to_due', offset_min: null, anchor: null },
        onDay(isoDate(day)),
        { ...cairo, brief_time: time },
        NOW,
      );
      const local = toLocal(new Date(at), ZONE);
      expect(isoDate(local)).toBe(isoDate(day));
      const skipped = isoDate(day) === '2026-04-24' || isoDate(day) === '2027-04-30';
      if (!(skipped && hour === 0)) expect([local.hour, local.minute]).toEqual([hour, minute]);
    }
  });

  test('property: a prayer anchor stays on its day, in Cairo and Aswan, for any offset of half a day', () => {
    const random = lcg(23);
    const anchors = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
    for (const clock of [cairo, aswan]) {
      for (let index = 0; index < 400; index += 1) {
        const day = addDays({ year: 2026, month: 1, day: 1 }, Math.floor(random() * 730));
        const anchor = anchors[Math.floor(random() * anchors.length)] ?? 'asr';
        const offset = Math.floor(random() * 1441) - 720;
        const at = fire(
          { rule: 'prayer_anchor', offset_min: offset, anchor },
          onDay(isoDate(day)),
          clock,
          NOW,
        );
        expect(at).toBe(
          anchorToInstant(day, anchorSpecOf(anchor, offset), clock.prayerTimes).toISOString(),
        );
        // The day comes back from the stored fire_at: what update and recompute rely on.
        expect(isoDate(anchorDayOf(new Date(at), offset, ZONE))).toBe(isoDate(day));
      }
    }
  });
});

describe('recomputeFireAt (Behavior 4, Behavior 10)', () => {
  const row = (
    rule: 'absolute' | 'relative_to_due' | 'prayer_anchor',
    fire_at: string,
    extra = {},
  ) => ({
    rule,
    offset_min: null,
    anchor: null,
    fire_at,
    status: 'scheduled' as const,
    snoozed_until: null,
    ...extra,
  });
  const recompute = (...args: Parameters<typeof recomputeFireAt>) => {
    const result = recomputeFireAt(...args);
    if (!result.ok) throw new Error(result.reason);
    return result.fire_at.toISOString();
  };

  test('absolute keeps its wall clock in a new zone, and its instant in the same one', () => {
    const at = '2026-12-21T16:00:00.000Z'; // 18:00 in Cairo
    expect(
      recompute(row('absolute', at), NO_DUE, { ...cairo, zone: 'Asia/Dubai' }, NOW, ZONE),
    ).toBe('2026-12-21T14:00:00.000Z');
    expect(recompute(row('absolute', at), NO_DUE, cairo, NOW)).toBe(at);
    // The second 23:30 of 28 October 2027 stays the second one when nothing moved.
    const second = '2027-10-28T21:30:00.000Z';
    expect(recompute(row('absolute', second), NO_DUE, cairo, NOW, ZONE)).toBe(second);
  });

  test('relative_to_due follows the due, and has none when the due is gone', () => {
    const relative = row('relative_to_due', '2026-12-21T14:45:00.000Z', { offset_min: 15 });
    expect(recompute(relative, exact('2026-12-24T15:00:00.000Z'), cairo, NOW)).toBe(
      '2026-12-24T14:45:00.000Z',
    );
    expect(recomputeFireAt(relative, NO_DUE, cairo, NOW)).toEqual({ ok: false, reason: 'no_due' });
  });

  test('a prayer anchor stays on its day and takes the prayer times of the new place', () => {
    const cairoMaghrib = '2026-12-21T15:14:00.000Z';
    const anchored = row('prayer_anchor', cairoMaghrib, { anchor: 'maghrib', offset_min: 15 });
    expect(wall(recompute(anchored, onDay('2026-12-28'), aswan, NOW))).toBe('2026-12-21 17:21');
  });
});

describe('effective fire time and dedupe key', () => {
  test('a snoozed reminder fires at snoozed_until; a fired or cancelled one waits for nothing', () => {
    const base = { fire_at: '2026-12-21T14:00:00.000Z', snoozed_until: null };
    expect(effectiveFireAt({ ...base, status: 'scheduled' })).toBe(base.fire_at);
    expect(
      effectiveFireAt({ ...base, status: 'snoozed', snoozed_until: '2026-12-21T15:00:00.000Z' }),
    ).toBe('2026-12-21T15:00:00.000Z');
    expect(effectiveFireAt({ ...base, status: 'fired' })).toBeNull();
    expect(effectiveFireAt({ ...base, status: 'cancelled' })).toBeNull();
  });

  test('one key per reminder and fire time, whatever the spelling', () => {
    expect(
      reminderDedupeKey('01900000-0000-7000-8000-00000000ABCD', '2026-12-21T16:00:00+02:00'),
    ).toBe('reminder:01900000-0000-7000-8000-00000000abcd:2026-12-21T14:00:00.000Z');
  });
});

describe('snoozeUntil (Behavior 7)', () => {
  const clock: SnoozeClock = { ...cairo, work_days: [0, 1, 2, 3, 4, 5, 6] };

  test('10 minutes and an hour', () => {
    expect(snoozeUntil('10m', NOW, clock).toISOString()).toBe('2026-12-19T10:10:00.000Z');
    expect(snoozeUntil('1h', NOW, clock).toISOString()).toBe('2026-12-19T11:00:00.000Z');
  });

  test('[F4.3-AC4] «بعد الصلاة الجاية» at 13:10 on a day when Asr is 15:20 is Asr + 10 min', () => {
    // 15 February 2027: Asr is 15:20 in Cairo (UTC+2).
    const now = new Date('2027-02-15T11:10:00.000Z');
    expect(wall(snoozeUntil('next_prayer', now, clock).toISOString())).toBe('2027-02-15 15:30');
  });

  test('«بعد الصلاة الجاية» after Isha is the next Fajr', () => {
    const now = new Date('2026-12-19T20:00:00.000Z'); // 22:00 in Cairo
    expect(wall(snoozeUntil('next_prayer', now, clock).toISOString())).toBe('2026-12-20 05:23');
  });

  test('«بكرة الصبح» is brief_time on the next work day', () => {
    // Thursday 24 December 2026, days off Friday and Saturday: Sunday 27th at 08:00.
    const thursday = new Date('2026-12-24T18:00:00.000Z');
    expect(
      wall(
        snoozeUntil('tomorrow_morning', thursday, {
          ...clock,
          work_days: [0, 1, 2, 3, 4],
        }).toISOString(),
      ),
    ).toBe('2026-12-27 08:00');
    // Every day a work day (D-097): Friday.
    expect(wall(snoozeUntil('tomorrow_morning', thursday, clock).toISOString())).toBe(
      '2026-12-25 08:00',
    );
  });
});
