// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { readSettings } from '../settings/groups.js';
import {
  type PrefsRow,
  readLocation,
  readPlanningPrefs,
  readPrefs,
  readReligiousPrefs,
  type ReligiousFeature,
} from './prefs.js';

const FEATURES: ReligiousFeature[] = [
  'prayer_anchors',
  'prayer_display',
  'jumuah_block',
  'ramadan_mode',
  'habit_templates',
  'ramadan_stats',
];
const allFeatures = (on: boolean) =>
  Object.fromEntries(FEATURES.map((feature) => [feature, on])) as Record<ReligiousFeature, boolean>;

/** The owner's row: religious features on (D-038), nothing else changed. */
const owner: PrefsRow = { religious_features_enabled: true };

describe('readPlanningPrefs', () => {
  test('an empty row gives the defaults of 02 §2.14.2, with the brief on every day', () => {
    const prefs = readPlanningPrefs({});
    expect(prefs).toMatchObject({
      slack_pct: 20,
      default_estimate_min: 30,
      plan_auto_commit: 'offer',
      plan_weekends: 'personal_only',
      brief_time: '08:00',
      brief_weather: false,
      close_day_time: '21:30',
      postpone_threshold: 3,
      postpone_police: true,
      focus_default_min: 50,
      weekly_review_slot: { weekday: 5, anchor: 'dhuhr', offset_min: 90, fallback_time: '14:00' },
    });
    // D-097: every day is a work day, in the order of a week that starts on Saturday (D-036).
    expect(prefs.brief_days).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(prefs.energy_profile).toHaveLength(24);
    // Without an answer to the onboarding question, the focus timer does not stop for the prayer.
    expect(prefs.focus_pause_at_prayer).toBe(false);
  });

  test('no row at all, or a row that is not an object, gives the same defaults', () => {
    const defaults = readPlanningPrefs({});
    expect(readPlanningPrefs(null)).toEqual(defaults);
    expect(readPlanningPrefs(undefined)).toEqual(defaults);
    expect(readPlanningPrefs({ planning_prefs: 'broken', time_prefs: [1, 2] })).toEqual(defaults);
  });

  test('the stored values win over the defaults', () => {
    const prefs = readPlanningPrefs({
      ...owner,
      planning_prefs: {
        v: 1,
        slack_pct: 0,
        default_estimate_min: 480,
        plan_auto_commit: 'on',
        plan_weekends: 'off',
        brief_weather: true,
        postpone_threshold: 20,
        postpone_police: false,
        focus_default_min: 5,
      },
    });
    expect(prefs).toMatchObject({
      slack_pct: 0,
      default_estimate_min: 480,
      plan_auto_commit: 'on',
      plan_weekends: 'off',
      brief_weather: true,
      postpone_threshold: 20,
      postpone_police: false,
      focus_default_min: 5,
    });
  });

  test('a value out of range, of a wrong type or unknown to this app falls back to its own default only', () => {
    const prefs = readPlanningPrefs({
      planning_prefs: {
        v: 7,
        slack_pct: 81,
        default_estimate_min: 4,
        plan_auto_commit: 'always',
        plan_weekends: null,
        brief_time: '24:00',
        postpone_threshold: 2.5,
        focus_default_min: '50',
        energy_profile: ['high'],
        field_of_a_newer_app: { anything: true },
        close_day_time: '22:15',
      },
    });
    expect(prefs).toMatchObject({
      slack_pct: 20,
      default_estimate_min: 30,
      plan_auto_commit: 'offer',
      plan_weekends: 'personal_only',
      brief_time: '08:00',
      postpone_threshold: 3,
      focus_default_min: 50,
      close_day_time: '22:15',
    });
    expect(prefs.energy_profile).toEqual(readSettings('planning_prefs', {}).energy_profile);
    expect(prefs).not.toHaveProperty('field_of_a_newer_app');
    expect(prefs).not.toHaveProperty('v');
  });

  test('the edges of the ranges are accepted', () => {
    const low = readPlanningPrefs({
      planning_prefs: { slack_pct: 0, default_estimate_min: 5, postpone_threshold: 2 },
    });
    const high = readPlanningPrefs({
      planning_prefs: { slack_pct: 80, default_estimate_min: 480, postpone_threshold: 20 },
    });
    expect(low).toMatchObject({ slack_pct: 0, default_estimate_min: 5, postpone_threshold: 2 });
    expect(high).toMatchObject({
      slack_pct: 80,
      default_estimate_min: 480,
      postpone_threshold: 20,
    });
  });

  test('without brief days of their own, the brief follows the work days', () => {
    const prefs = readPlanningPrefs({ time_prefs: { work_days: [4, 0, 1, 2, 3] } });
    expect(prefs.brief_days).toEqual([0, 1, 2, 3, 4]);
  });

  test('brief days of their own win, in the order of the week, also on a day off', () => {
    const prefs = readPlanningPrefs({
      time_prefs: { work_days: [0, 1, 2, 3, 4] },
      planning_prefs: { brief_days: [5, 0, 6] },
    });
    expect(prefs.brief_days).toEqual([6, 0, 5]);
    const mondayWeek = readPlanningPrefs({
      time_prefs: { week_start: 1 },
      planning_prefs: { brief_days: [0, 1, 6] },
    });
    expect(mondayWeek.brief_days).toEqual([1, 6, 0]);
  });

  test('an empty list means no brief on any day, and a list with a repeated day is not a list', () => {
    expect(readPlanningPrefs({ planning_prefs: { brief_days: [] } }).brief_days).toEqual([]);
    expect(readPlanningPrefs({ planning_prefs: { brief_days: [1, 1] } }).brief_days).toEqual([
      6, 0, 1, 2, 3, 4, 5,
    ]);
    expect(readPlanningPrefs({ planning_prefs: { brief_days: [7] } }).brief_days).toHaveLength(7);
  });

  test('focus pauses at the prayer only with the switch, the prayer anchors and its own setting on', () => {
    expect(readPlanningPrefs(owner).focus_pause_at_prayer).toBe(true);
    expect(
      readPlanningPrefs({ ...owner, planning_prefs: { focus_pause_at_prayer: false } })
        .focus_pause_at_prayer,
    ).toBe(false);
    expect(
      readPlanningPrefs({ ...owner, religious_prefs: { features: { prayer_anchors: false } } })
        .focus_pause_at_prayer,
    ).toBe(false);
    expect(readPlanningPrefs({ religious_features_enabled: false }).focus_pause_at_prayer).toBe(
      false,
    );
  });

  test('the result is a copy: changing it changes neither the defaults nor the next read', () => {
    const first = readPlanningPrefs({});
    first.energy_profile[0] = 'high';
    first.brief_days.push(9);
    const second = readPlanningPrefs({});
    expect(second.energy_profile[0]).toBe('off');
    expect(second.brief_days).toHaveLength(7);
  });
});

describe('readReligiousPrefs', () => {
  test('[F5.1-AC11] the owner has every feature, every prayer block and the Jumu’ah block', () => {
    const prefs = readReligiousPrefs(owner);
    expect(prefs.enabled).toBe(true);
    expect(prefs.features).toEqual(allFeatures(true));
    expect(prefs.blocks).toEqual({ prayers: true, jumuah: true });
    expect(prefs.ramadan_mode).toBe('auto');
  });

  test('the defaults of 02 §2.14.2 fill what the row does not say', () => {
    const prefs = readReligiousPrefs(owner);
    expect(prefs.prayer_buffer_min).toEqual({
      fajr: 15,
      dhuhr: 15,
      asr: 15,
      maghrib: 15,
      isha: 15,
    });
    expect(prefs.prayer_quiet_min).toBe(15);
    expect(prefs.jumuah_block_min).toBe(60);
    expect(prefs.ramadan_profile).toMatchObject({
      work_hours: null,
      energy_profile: null,
      brief_time: '10:00',
      close_day_time: '23:30',
      capacity_factor: 0.75,
      last_ten_capacity_factor: null,
      iftar_quiet: { before_min: 45, after_min: 60 },
      taraweeh: { enabled: true, duration_min: 90 },
      suhoor_offset_min: 60,
      per_workspace: {},
    });
  });

  test.each([
    ['not answered yet (NULL)', null],
    ['missing', undefined],
    ['switched off', false],
    ['a string from a broken client', 'true'],
    ['a number', 1],
  ])('[F5.1-AC11] with the master switch %s, nothing religious is in force', (_, value) => {
    const prefs = readReligiousPrefs({ religious_features_enabled: value });
    expect(prefs.enabled).toBe(false);
    expect(prefs.features).toEqual(allFeatures(false));
    expect(prefs.blocks).toEqual({ prayers: false, jumuah: false });
    expect(prefs.ramadan_mode).toBe('off');
  });

  test('the master switch off also wins over features that were switched on one by one', () => {
    const prefs = readReligiousPrefs({
      religious_features_enabled: false,
      religious_prefs: { features: allFeatures(true), ramadan_mode: 'on' },
    });
    expect(prefs.features).toEqual(allFeatures(false));
    expect(prefs.ramadan_mode).toBe('off');
  });

  test.each(FEATURES)('switching off only %s leaves the other features on', (feature) => {
    const prefs = readReligiousPrefs({
      ...owner,
      religious_prefs: { features: { [feature]: false } },
    });
    expect(prefs.features).toEqual({ ...allFeatures(true), [feature]: false });
  });

  test('[F5.1-AC11] without the prayer anchors there is no prayer block, and so no Jumu’ah block', () => {
    const prefs = readReligiousPrefs({
      ...owner,
      religious_prefs: { features: { prayer_anchors: false } },
    });
    expect(prefs.blocks).toEqual({ prayers: false, jumuah: false });
    // The chip and the prayer table are their own switch (F5.6).
    expect(prefs.features.prayer_display).toBe(true);
  });

  test('[F5.1-AC11] without the Jumu’ah block, Friday keeps the ordinary prayer blocks', () => {
    const prefs = readReligiousPrefs({
      ...owner,
      religious_prefs: { features: { jumuah_block: false } },
    });
    expect(prefs.blocks).toEqual({ prayers: true, jumuah: false });
  });

  test('Ramadan mode counts only while its feature is in force', () => {
    const on = { ...owner, religious_prefs: { ramadan_mode: 'on' } };
    expect(readReligiousPrefs(on).ramadan_mode).toBe('on');
    expect(
      readReligiousPrefs({ ...owner, religious_prefs: { ramadan_mode: 'off' } }).ramadan_mode,
    ).toBe('off');
    expect(
      readReligiousPrefs({
        ...owner,
        religious_prefs: { ramadan_mode: 'on', features: { ramadan_mode: false } },
      }).ramadan_mode,
    ).toBe('off');
    expect(
      readReligiousPrefs({ ...owner, religious_prefs: { ramadan_mode: 'sometimes' } }).ramadan_mode,
    ).toBe('auto');
  });

  test('stored buffers and blocks win, a wrong one takes its own default, and the rest stays', () => {
    const prefs = readReligiousPrefs({
      ...owner,
      religious_prefs: {
        v: 1,
        prayer_buffer_min: { fajr: 0, dhuhr: 240, asr: 241, maghrib: -1, isha: 'x' },
        jumuah_block_min: 90,
        prayer_quiet_min: 2.5,
        features: { prayer_display: 'no', retired_prayer_blocks: false },
        ramadan_profile: { capacity_factor: 0.5, brief_time: '9:00' },
      },
    });
    expect(prefs.prayer_buffer_min).toEqual({
      fajr: 0,
      dhuhr: 240,
      asr: 15,
      maghrib: 15,
      isha: 15,
    });
    expect(prefs.jumuah_block_min).toBe(90);
    expect(prefs.prayer_quiet_min).toBe(15);
    expect(prefs.features).toEqual(allFeatures(true));
    expect(prefs.ramadan_profile.capacity_factor).toBe(0.5);
    expect(prefs.ramadan_profile.brief_time).toBe('10:00');
  });

  test('E5 adds no religious field of its own (cycle 3): the keys are those of 02 §2.14.2', () => {
    expect(Object.keys(readReligiousPrefs(owner).features).sort()).toEqual([...FEATURES].sort());
    expect(Object.keys(readReligiousPrefs(owner)).sort()).toEqual(
      [
        'blocks',
        'enabled',
        'features',
        'jumuah_block_min',
        'prayer_buffer_min',
        'prayer_quiet_min',
        'ramadan_mode',
        'ramadan_profile',
      ].sort(),
    );
  });
});

describe('readLocation', () => {
  test('nothing chosen yet: no city and no centroid', () => {
    expect(readLocation({})).toEqual({ city: null, centroid: null });
    expect(readLocation(null)).toEqual({ city: null, centroid: null });
    expect(readLocation({ location_city: null, location_lat: null, location_lng: null })).toEqual({
      city: null,
      centroid: null,
    });
  });

  test('the city, trimmed, and its centroid', () => {
    expect(
      readLocation({ location_city: '  Alexandria ', location_lat: 31.2, location_lng: 29.92 }),
    ).toEqual({ city: 'Alexandria', centroid: { lat: 31.2, lng: 29.92 } });
  });

  test('the edges of the coordinates are places', () => {
    expect(readLocation({ location_lat: -90, location_lng: 180 }).centroid).toEqual({
      lat: -90,
      lng: 180,
    });
    expect(readLocation({ location_lat: 90, location_lng: -180 }).centroid).toEqual({
      lat: 90,
      lng: -180,
    });
  });

  test.each([
    ['only a latitude', { location_lat: 30.04 }],
    ['only a longitude', { location_lng: 31.24 }],
    ['a latitude past the pole', { location_lat: 90.01, location_lng: 31.24 }],
    ['a longitude past the date line', { location_lat: 30.04, location_lng: 180.01 }],
    ['a precise GPS fix (D-042)', { location_lat: 30.0444, location_lng: 31.2357 }],
    ['coordinates as text', { location_lat: '30.04', location_lng: '31.24' }],
    ['a value that is not a number', { location_lat: Number.NaN, location_lng: 31.24 }],
  ])('%s gives no centroid', (_, row) => {
    expect(readLocation(row).centroid).toBeNull();
  });

  test.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['too long', 'x'.repeat(201)],
    ['not text', 42],
  ])('a city that is %s is no city', (_, city) => {
    expect(readLocation({ location_city: city }).city).toBeNull();
  });

  test('a city of 200 characters is still a city', () => {
    expect(readLocation({ location_city: 'x'.repeat(200) }).city).toHaveLength(200);
  });
});

describe('readPrefs', () => {
  test('reads the three parts from one row, ignoring the columns that E5 does not need', () => {
    const row = {
      id: '00000000-0000-4000-8000-000000000001',
      locale: 'ar',
      notify_prefs: { nudge_level: 'low' },
      religious_features_enabled: true,
      location_city: 'Cairo',
      location_lat: 30.04,
      location_lng: 31.24,
      planning_prefs: { slack_pct: 10 },
    };
    const prefs = readPrefs(row);
    expect(prefs).toEqual({
      planning: readPlanningPrefs(row),
      religious: readReligiousPrefs(row),
      location: readLocation(row),
    });
    expect(prefs.planning.slack_pct).toBe(10);
    expect(prefs.religious.enabled).toBe(true);
    expect(prefs.location.city).toBe('Cairo');
  });

  test('is pure: the same row gives the same answer and stays as it was', () => {
    const row = {
      religious_features_enabled: true,
      planning_prefs: { brief_days: [1, 0] },
      religious_prefs: { features: { jumuah_block: false } },
    };
    const before = JSON.parse(JSON.stringify(row)) as typeof row;
    expect(readPrefs(row)).toEqual(readPrefs(row));
    expect(row).toEqual(before);
  });

  test('a value inherited from the prototype is not a column', () => {
    const row = Object.create({
      religious_features_enabled: true,
      location_city: 'Giza',
    }) as PrefsRow;
    expect(readPrefs(row).religious.enabled).toBe(false);
    expect(readPrefs(row).location.city).toBeNull();
  });
});
