// SPDX-License-Identifier: AGPL-3.0-only
// The prayer display's arithmetic (F5.6 Behavior 6, T5.6-05): the next prayer and the minutes left, when screen readers
// hear the countdown, the calendar markers, and the D-038 gates. Every time is core/time/prayer's; the days when Cairo's
// clocks move (last Friday of April, last Thursday of October) are here because the countdown is a difference of
// instants, not of wall clocks.
import { CAIRO, prayerTimes } from '@dawwen/core/prayer';
import { toLocal } from '@dawwen/core/zone';
import { cityById } from '@dawwen/i18n/places';
import {
  ANNOUNCE_AT_MINUTES,
  announcementStep,
  minutesUntil,
  nextPrayer,
  prayerMarkers,
} from '../src/prayer/prayer-model';
import {
  normalizeReligiousColumns,
  religiousSwitches,
  showsPrayerTimes,
  type TimeSettingsRow,
} from '../src/settings/content/time-model';

const ZONE = 'Africa/Cairo';
const times = (year: number, month: number, day: number) =>
  prayerTimes({ year, month, day }, CAIRO);
const wallMinutes = (at: Date) => {
  const { hour, minute } = toLocal(at, ZONE);
  return hour * 60 + minute;
};

describe('nextPrayer', () => {
  it('is the first prayer of the day after now: Dhuhr at 10:00 in Cairo', () => {
    const now = new Date('2026-12-31T08:00:00Z');
    expect(nextPrayer(now, CAIRO, ZONE)).toEqual({
      prayer: 'dhuhr',
      at: times(2026, 12, 31).dhuhr,
      isJumuah: false,
    });
  });

  it('skips sunrise, which is not a prayer: Dhuhr right after Fajr', () => {
    const fajr = times(2026, 12, 31).fajr;
    const now = new Date(fajr.getTime() + 60_000);
    expect(nextPrayer(now, CAIRO, ZONE).prayer).toBe('dhuhr');
  });

  it("is tomorrow's Fajr after Isha, and today's Fajr between midnight and Fajr", () => {
    const afterIsha = new Date(times(2026, 12, 31).isha.getTime() + 60_000);
    expect(nextPrayer(afterIsha, CAIRO, ZONE)).toEqual({
      prayer: 'fajr',
      at: times(2027, 1, 1).fajr,
      isJumuah: false,
    });
    // 00:30 in Cairo on 1 January.
    const afterMidnight = new Date('2026-12-31T22:30:00Z');
    expect(nextPrayer(afterMidnight, CAIRO, ZONE).at).toEqual(times(2027, 1, 1).fajr);
  });

  it("names Friday's Dhuhr Jumu'ah, on the city's calendar", () => {
    // Friday 1 January 2027, 09:00 in Cairo.
    const friday = new Date('2027-01-01T07:00:00Z');
    expect(nextPrayer(friday, CAIRO, ZONE)).toMatchObject({ prayer: 'dhuhr', isJumuah: true });
  });

  it('uses the city it is given: Alexandria is not Cairo', () => {
    const alexandria = cityById('eg-alexandria');
    if (!alexandria) throw new Error('No Alexandria');
    const now = new Date('2026-12-31T08:00:00Z');
    const place = { latitude: alexandria.latitude, longitude: alexandria.longitude };
    expect(nextPrayer(now, place, ZONE).at).toEqual(
      prayerTimes({ year: 2026, month: 12, day: 31 }, place).dhuhr,
    );
    expect(nextPrayer(now, place, ZONE).at).not.toEqual(times(2026, 12, 31).dhuhr);
  });
});

describe('the countdown on the days when Cairo changes its clocks', () => {
  it('counts the real minutes to Fajr across the spring jump (00:00 → 01:00, 30 April 2027)', () => {
    // 23:30 on Thursday 29 April, still UTC+2; Fajr of the 30th is in summer time.
    const now = new Date('2027-04-29T21:30:00Z');
    const next = nextPrayer(now, CAIRO, ZONE);
    expect(next.prayer).toBe('fajr');
    expect(next.at).toEqual(times(2027, 4, 30).fajr);
    const wallGap = 24 * 60 - (23 * 60 + 30) + wallMinutes(next.at);
    // The wall clock skips an hour, so an hour less is left than it shows.
    expect(minutesUntil(now, next.at)).toBe(wallGap - 60);
  });

  it('counts the real minutes to Fajr across the autumn fall-back (28 October 2027)', () => {
    // 23:30 summer time on Thursday 28 October: at 24:00 the clocks go back to 23:00.
    const now = new Date('2027-10-28T20:30:00Z');
    const next = nextPrayer(now, CAIRO, ZONE);
    expect(next.at).toEqual(times(2027, 10, 29).fajr);
    const wallGap = 24 * 60 - (23 * 60 + 30) + wallMinutes(next.at);
    expect(minutesUntil(now, next.at)).toBe(wallGap + 60);
  });
});

describe('minutesUntil', () => {
  it('rounds up, and is never 0 before the adhan', () => {
    const at = new Date('2027-01-01T10:00:00Z');
    expect(minutesUntil(new Date('2027-01-01T09:00:00Z'), at)).toBe(60);
    expect(minutesUntil(new Date('2027-01-01T09:00:01Z'), at)).toBe(60);
    expect(minutesUntil(new Date('2027-01-01T09:59:30Z'), at)).toBe(1);
    expect(minutesUntil(at, at)).toBe(1);
  });
});

describe('announcementStep', () => {
  it.each([
    [240, null],
    [61, null],
    [60, 60],
    [47, 60],
    [31, 60],
    [30, 30],
    [16, 30],
    [15, 15],
    [6, 15],
    [5, 5],
    [2, 5],
    [1, 1],
  ])('%i minutes left is step %p', (left, step) => {
    expect(announcementStep(left)).toBe(step);
  });

  it('changes only at the announced minutes, so a screen reader hears five lines in an hour', () => {
    const steps = Array.from({ length: 120 }, (_, index) => announcementStep(120 - index));
    const changes = steps.filter((step, index) => index > 0 && step !== steps[index - 1]);
    expect(changes).toEqual([...ANNOUNCE_AT_MINUTES]);
  });
});

describe('prayerMarkers', () => {
  it("puts the five prayers of each day at their minutes on the city's clock", () => {
    const markers = prayerMarkers(['2026-12-31', '2027-01-01'], CAIRO, ZONE);
    expect(markers).toHaveLength(10);
    expect(markers.map(({ prayer }) => prayer).slice(0, 5)).toEqual([
      'fajr',
      'dhuhr',
      'asr',
      'maghrib',
      'isha',
    ]);
    const asr = markers.find(({ day, prayer }) => day === '2027-01-01' && prayer === 'asr');
    expect(asr?.at).toEqual(times(2027, 1, 1).asr);
    expect(asr?.minutes).toBe(wallMinutes(times(2027, 1, 1).asr));
    const minutes = markers.slice(0, 5).map((marker) => marker.minutes);
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b));
  });

  it('follows the summer clock on the day it starts', () => {
    const before = prayerMarkers(['2027-04-29'], CAIRO, ZONE);
    const after = prayerMarkers(['2027-04-30'], CAIRO, ZONE);
    const dhuhr = (markers: typeof before) => markers.find((m) => m.prayer === 'dhuhr')?.minutes;
    // Dhuhr moves by under a minute a day in the sun's time, and by an hour on the clock.
    expect((dhuhr(after) ?? 0) - (dhuhr(before) ?? 0)).toBeGreaterThanOrEqual(59);
    expect((dhuhr(after) ?? 0) - (dhuhr(before) ?? 0)).toBeLessThanOrEqual(61);
  });

  it('refuses what is not a day', () => {
    expect(() => prayerMarkers(['2027-02-30'], CAIRO, ZONE)).toThrow(RangeError);
  });
});

describe('the gates of D-038', () => {
  const row = (
    enabled: TimeSettingsRow['religious_features_enabled'],
    features: Record<string, boolean> = {},
  ) => ({
    religious_features_enabled: enabled,
    religious_prefs: JSON.stringify({ v: 1, features }),
  });

  it('[F5.6-AC5] the main switch off hides the display and the anchors, whatever the features say', () => {
    for (const enabled of [0, false, null]) {
      expect(religiousSwitches(row(enabled))).toEqual({
        isOn: false,
        prayerDisplay: false,
        prayerAnchors: false,
        jumuahBlock: false,
      });
      expect(showsPrayerTimes(row(enabled))).toBe(false);
    }
    expect(religiousSwitches(undefined).isOn).toBe(false);
  });

  it('[F5.6-AC5] only prayer_display off: no chip, markers or table, but blocks and the quiet window stay', () => {
    expect(religiousSwitches(row(1, { prayer_display: false }))).toEqual({
      isOn: true,
      prayerDisplay: false,
      prayerAnchors: true,
      jumuahBlock: true,
    });
  });

  it('[F5.6-AC5] only prayer_anchors off: the chip, markers and table stay', () => {
    expect(religiousSwitches(row(true, { prayer_anchors: false }))).toMatchObject({
      prayerDisplay: true,
      prayerAnchors: false,
    });
  });
});

describe('normalizeReligiousColumns: the SQLite row in the shape core readers take', () => {
  it.each([
    [1, true],
    [true, true],
    [0, false],
    [false, false],
    [null, false],
  ] as const)('religious_features_enabled %p is %p', (enabled, expected) => {
    expect(
      normalizeReligiousColumns({ religious_features_enabled: enabled, religious_prefs: null })
        .religious_features_enabled,
    ).toBe(expected);
  });

  it('parses the JSON text of religious_prefs', () => {
    const text = JSON.stringify({ v: 1, features: { prayer_display: false } });
    expect(
      normalizeReligiousColumns({ religious_features_enabled: 1, religious_prefs: text }),
    ).toEqual({
      religious_features_enabled: true,
      religious_prefs: { v: 1, features: { prayer_display: false } },
    });
  });

  it('keeps an object that is already parsed', () => {
    const prefs = { v: 1 } as unknown as string;
    expect(
      normalizeReligiousColumns({ religious_features_enabled: 1, religious_prefs: prefs })
        .religious_prefs,
    ).toEqual({ v: 1 });
  });

  it.each([null, '', 'not json', '[1]', '7'])(
    'reads religious_prefs %p as null, so the defaults apply',
    (text) => {
      expect(
        normalizeReligiousColumns({ religious_features_enabled: 1, religious_prefs: text })
          .religious_prefs,
      ).toBeNull();
    },
  );

  it('is all off and defaults with no row', () => {
    expect(normalizeReligiousColumns(undefined)).toEqual({
      religious_features_enabled: false,
      religious_prefs: null,
    });
  });
});
