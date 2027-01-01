// SPDX-License-Identifier: AGPL-3.0-only
// What Settings → Time & prayer (E0 F0.9, T0.9-03) derives from the synced settings: the place of the prayer times
// (the city's own coordinates, D-042), the switches of the table (D-038), the days off (D-097), the holidays (D-041)
// and the weekly review slot (D-039).
import { CAIRO, prayerTimes } from '@dawwen/core/prayer';
import { readSettings } from '@dawwen/core/settings/groups';
import { cityById } from '@dawwen/i18n/places';
import {
  cityZone,
  dayOfWeekday,
  groupOf,
  prayerPlace,
  reviewSlotText,
  showsPrayerTimes,
  TIME_SETTINGS_QUERY,
  todaysPrayers,
  toggleDayOff,
  upcomingHolidays,
  weekOrder,
} from '../src/settings/content/time-model';

describe('the row', () => {
  it('reads no column that could hold more than the city', () => {
    expect(TIME_SETTINGS_QUERY).toBe(
      'SELECT location_city, numerals, location_lat, location_lng, religious_features_enabled, time_prefs, planning_prefs, religious_prefs FROM user_settings LIMIT 1',
    );
  });

  it('reads a group from its JSON text, and its defaults from nothing or from text that is broken', () => {
    expect(groupOf('time_prefs', '{"v":1,"work_days":[0,1,2,3,4]}').work_days).toEqual([
      0, 1, 2, 3, 4,
    ]);
    expect(groupOf('time_prefs', null).work_days).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(groupOf('planning_prefs', '{not json').brief_time).toBe('08:00');
    expect(groupOf('planning_prefs', undefined).close_day_time).toBe('21:30');
  });
});

describe('the prayer times', () => {
  it("take today from the chosen city's zone, Cairo's until one is chosen", () => {
    expect(cityZone('eg-aswan')).toBe('Africa/Cairo');
    expect(cityZone('sa-makkah')).toBe('Asia/Riyadh');
    expect(cityZone(null)).toBe('Africa/Cairo');
    expect(cityZone('nowhere')).toBe('Africa/Cairo');
  });

  it('are computed at the city that is stored, and at Cairo before one is chosen', () => {
    expect(prayerPlace({ location_lat: 31.2, location_lng: 29.92 })).toEqual({
      latitude: 31.2,
      longitude: 29.92,
    });
    expect(prayerPlace({ location_lat: null, location_lng: null })).toBe(CAIRO);
    expect(prayerPlace(undefined)).toBe(CAIRO);
  });

  it('[F0.9-AC1] for Alexandria are those of core/time/prayer at its coordinates', () => {
    const alexandria = cityById('eg-alexandria');
    if (!alexandria) throw new Error('No Alexandria');
    const place = prayerPlace({
      location_lat: alexandria.latitude,
      location_lng: alexandria.longitude,
    });
    const day = { year: 2026, month: 12, day: 31 };
    const times = prayerTimes(day, place);
    const rows = todaysPrayers(day, place, new Date('2026-12-31T00:00:00Z'));
    expect(rows.map(({ prayer }) => prayer)).toEqual(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
    for (const { prayer, at } of rows) expect(at).toEqual(times[prayer]);
    // Alexandria is west of Cairo: its Maghrib is later.
    expect(times.maghrib.getTime()).toBeGreaterThan(prayerTimes(day, CAIRO).maghrib.getTime());
  });

  it('marks the next prayer, and none after Isha', () => {
    const day = { year: 2026, month: 12, day: 31 };
    const times = prayerTimes(day, CAIRO);
    const afterDhuhr = new Date(times.dhuhr.getTime() + 60_000);
    expect(
      todaysPrayers(day, CAIRO, afterDhuhr)
        .filter(({ isNext }) => isNext)
        .map(({ prayer }) => prayer),
    ).toEqual(['asr']);
    const late = new Date(times.isha.getTime() + 60_000);
    expect(todaysPrayers(day, CAIRO, late).some(({ isNext }) => isNext)).toBe(false);
  });

  it('show only with the main switch and prayer_display on (D-038)', () => {
    const row = (enabled: number | boolean | null, prayer_display: boolean) => ({
      religious_features_enabled: enabled,
      religious_prefs: JSON.stringify({ v: 1, features: { prayer_display } }),
    });
    expect(showsPrayerTimes(row(1, true))).toBe(true);
    expect(showsPrayerTimes(row(true, true))).toBe(true);
    expect(showsPrayerTimes(row(1, false))).toBe(false);
    expect(showsPrayerTimes(row(0, true))).toBe(false);
    // Not answered yet counts as off.
    expect(showsPrayerTimes(row(null, true))).toBe(false);
    expect(showsPrayerTimes(undefined)).toBe(false);
  });
});

describe('the days off', () => {
  it('names each weekday from a day of the week, Sunday first', () => {
    expect(dayOfWeekday(0)).toBe('2026-12-27');
    expect(dayOfWeekday(5)).toBe('2027-01-01');
    expect(dayOfWeekday(6)).toBe('2027-01-02');
  });

  it('come in the order of the user week, Saturday first by default', () => {
    expect(weekOrder(6)).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(weekOrder(0)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('are the complement of work_days: a day off leaves it, a workday comes back in order', () => {
    expect(toggleDayOff([0, 1, 2, 3, 4, 5, 6], 5)).toEqual([0, 1, 2, 3, 4, 6]);
    expect(toggleDayOff([0, 1, 2, 3, 4], 6)).toEqual([0, 1, 2, 3, 4, 6]);
  });

  it('never leave a week without a workday', () => {
    expect(toggleDayOff([3], 3)).toBeNull();
    expect(toggleDayOff([3], 4)).toEqual([3, 4]);
  });
});

describe('the holidays (D-041)', () => {
  const today = { year: 2026, month: 12, day: 31 };

  it('list the coming year in date order, in the language of the interface', () => {
    const en = upcomingHolidays(today, 'en');
    expect(en[0]).toEqual({
      key: 'coptic_christmas',
      name: 'Coptic Christmas',
      start: '2027-01-07',
      end: '2027-01-07',
      mayMove: false,
    });
    const starts = en.map(({ start }) => start);
    expect(starts).toEqual(starts.toSorted());
    expect(starts.every((start) => start >= '2026-12-31' && start < '2027-12-31')).toBe(true);
    expect(upcomingHolidays(today, 'ar')[0]?.name).toBe('عيد الميلاد المجيد');
  });

  it('say that the holidays of the Hijri calendar may move, and not the fixed ones', () => {
    const rows = upcomingHolidays(today, 'en');
    const ramadan = rows.find(({ key }) => key === 'ramadan');
    if (!ramadan) throw new Error('No Ramadan');
    expect(ramadan.mayMove).toBe(true);
    expect(ramadan.end > ramadan.start).toBe(true);
    expect(rows.find(({ key }) => key === 'eid_adha')?.mayMove).toBe(true);
    expect(rows.find(({ key }) => key === 'labour_day')?.mayMove).toBe(false);
  });

  it('keep a holiday that started last year and is not over', () => {
    // Ramadan 1452 runs from 26 December 2030 to 23 January 2031.
    const ramadan = upcomingHolidays({ year: 2031, month: 1, day: 10 }, 'en').find(
      ({ key }) => key === 'ramadan',
    );
    expect(ramadan?.start.startsWith('2030-12-')).toBe(true);
    expect(ramadan?.end.startsWith('2031-01-')).toBe(true);
  });

  it('keep a holiday that started before today and is not over', () => {
    // Eid al-Fitr 1448 starts in March 2027: on its second day it is still listed.
    const eid = upcomingHolidays(today, 'en').find(({ key }) => key === 'eid_fitr');
    if (!eid) throw new Error('No Eid al-Fitr');
    const [year, month, day] = eid.start.split('-').map(Number) as [number, number, number];
    const second = { year, month, day: day + 1 };
    expect(upcomingHolidays(second, 'en').some(({ key }) => key === 'eid_fitr')).toBe(true);
  });
});

describe('the weekly review slot (D-039)', () => {
  const planning = readSettings('planning_prefs', {});

  it('is Friday after Jumuah by default', () => {
    expect(reviewSlotText(planning.weekly_review_slot, true)).toEqual({
      kind: 'after',
      weekday: 5,
      minutes: 90,
      prayer: 'jumuah',
    });
  });

  it('takes its fallback time without the religious features', () => {
    expect(reviewSlotText(planning.weekly_review_slot, false)).toEqual({
      kind: 'at',
      weekday: 5,
      time: '14:00',
    });
  });

  it('reads a time, and an offset before a prayer of another day', () => {
    expect(reviewSlotText({ weekday: 4, anchor: 'time', time: '19:00' }, true)).toEqual({
      kind: 'at',
      weekday: 4,
      time: '19:00',
    });
    expect(
      reviewSlotText(
        { weekday: 5, anchor: 'maghrib', offset_min: -30, fallback_time: '17:00' },
        true,
      ),
    ).toEqual({ kind: 'before', weekday: 5, minutes: 30, prayer: 'maghrib' });
    expect(
      reviewSlotText({ weekday: 1, anchor: 'dhuhr', offset_min: 60, fallback_time: '14:00' }, true),
    ).toEqual({ kind: 'after', weekday: 1, minutes: 60, prayer: 'dhuhr' });
  });
});
