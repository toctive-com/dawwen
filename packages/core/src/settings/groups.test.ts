// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import type { Json } from '../commands/repo.js';
import type { Fields } from './fields.js';
import {
  groupPatchSchema,
  mergeSettings,
  readSettings,
  SETTINGS_GROUPS,
  type SettingsGroup,
} from './groups.js';
import { updateSettings } from './update.js';

const GROUPS = Object.keys(SETTINGS_GROUPS) as SettingsGroup[];
const WORKSPACE = '019af0a0-0000-7000-8000-000000000001';
const accepts = (group: string, patch: unknown) =>
  (updateSettings.args as z.ZodType).safeParse({ group, patch }).success;

/** Every single value of a group, with its path. */
function valuesOf(fields: Fields, path: string): [string, z.ZodType<Json>, Json][] {
  return Object.entries(fields).flatMap(([name, field]) => {
    const inner = `${path}.${name}`;
    if (field.kind === 'object') return valuesOf(field.fields, inner);
    return field.kind === 'value' ? [[inner, field.schema, field.default]] : [];
  });
}

describe('defaults', () => {
  const values = GROUPS.flatMap((group) => valuesOf(SETTINGS_GROUPS[group], group));

  test.each(values)('%s has a valid default', (_, schema, fallback) => {
    expect(schema.safeParse(fallback)).toMatchObject({ success: true, data: fallback });
  });

  test.each(values)('%s: null can only mean the default', (_, schema, fallback) => {
    // `settings.update` removes a field that is set to null.
    expect(schema.safeParse(null).success).toBe(fallback === null);
  });

  test('are the decisions of the owner', () => {
    expect(readSettings('time_prefs', { v: 1 })).toMatchObject({
      week_start: 6, // D-036
      day_rollover: 'fajr', // D-037
      work_days: [0, 1, 2, 3, 4, 5, 6], // D-097
      work_hours: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '09:00', end: '21:00' }],
    });
    expect(readSettings('religious_prefs', { v: 1 }).features).toEqual({
      prayer_anchors: true, // D-038
      prayer_display: true,
      jumuah_block: true,
      ramadan_mode: true,
      habit_templates: true,
      ramadan_stats: true,
    });
    expect(readSettings('planning_prefs', { v: 1 }).weekly_review_slot).toEqual({
      weekday: 5, // D-039
      anchor: 'dhuhr',
      offset_min: 90,
      fallback_time: '14:00',
    });
    expect(readSettings('notify_prefs', { v: 1 })).toMatchObject({
      push_previews: 'full', // D-043
      push_max_per_day: 12, // D-044
      long_content_channels: [], // D-048
      monthly_letter_include_text: false, // D-103
      nudge_windows: [{ start: '09:00', end: '22:00' }], // D-079
    });
    expect(readSettings('ai_prefs', { v: 1 })).toMatchObject({
      filing_autonomy: 'cautious', // D-032
      address_form: 'enta', // D-034
      qa_include_conversations: false, // D-047
      debug_bodies: false, // D-030
    });
    expect(readSettings('security_prefs', { v: 1 })).toEqual({
      app_lock: true, // D-045
      app_lock_after_min: 5,
      lock_screen_capture: true, // D-067
      new_device_strong_factor: false, // D-109
    });
  });

  test('[T0.9-14] spoken confirmations outside car mode are off until the owner turns them on', () => {
    expect(readSettings('capture_prefs', { v: 1 }).spoken_confirmations).toBe(false);
    expect(accepts('capture_prefs', { spoken_confirmations: true })).toBe(true);
    expect(accepts('capture_prefs', { spoken_confirmations: 'yes' })).toBe(false);
    expect(mergeSettings('capture_prefs', { v: 1 }, { spoken_confirmations: true })).toEqual({
      v: 1,
      spoken_confirmations: true,
    });
  });
});

describe('reading', () => {
  test.each([undefined, null, 'x', [], {}])('%j gives the defaults', (stored) => {
    expect(readSettings('portfolio_prefs', stored)).toEqual({
      hidden_workspace_ids: [],
      card_order: 'urgency',
      hide_personal_in_work_hours: false,
    });
  });

  test('ignores what another version of the app wrote, one field at a time', () => {
    const stored = { v: 9, card_order: 'colour', hide_personal_in_work_hours: true, zoom: 2 };
    expect(readSettings('portfolio_prefs', stored)).toEqual({
      hidden_workspace_ids: [],
      card_order: 'urgency',
      hide_personal_in_work_hours: true,
    });
    const dismissals = { a: { mode: 'permanent' }, b: { mode: 'week' }, c: 1 };
    expect(readSettings('shell_prefs', { today_dismissals: dismissals }).today_dismissals).toEqual({
      a: { mode: 'permanent' },
    });
  });

  test('a caller cannot change the default', () => {
    readSettings('time_prefs', {}).work_days.pop();
    expect(readSettings('time_prefs', {}).work_days).toHaveLength(7);
  });
});

describe('changing', () => {
  test('two devices change different fields, and both survive', () => {
    const first = mergeSettings('religious_prefs', { v: 1 }, { features: { jumuah_block: false } });
    const second = mergeSettings('religious_prefs', first, {
      features: { ramadan_stats: false },
      ramadan_profile: { per_workspace: { [WORKSPACE]: [] } },
    });
    expect(second).toEqual({
      v: 1,
      features: { jumuah_block: false, ramadan_stats: false },
      ramadan_profile: { per_workspace: { [WORKSPACE]: [] } },
    });
  });

  test('null removes a field or an entry', () => {
    const stored = { v: 1, today_dismissals: { a: { mode: 'permanent' }, b: { mode: 'x' } } };
    expect(mergeSettings('shell_prefs', stored, { today_dismissals: { a: null } })).toEqual({
      v: 1,
      today_dismissals: { b: { mode: 'x' } },
    });
    expect(mergeSettings('shell_prefs', { v: 1, addressed_name: 'x' }, { addressed_name: null }))
      // No field at all, so a later default applies.
      .toEqual({ v: 1 });
  });

  test('keeps what a newer app wrote', () => {
    const stored = { v: 2, zoom: 2, car: { seat: 1 } };
    expect(mergeSettings('capture_prefs', stored, { car: { mic: 'bluetooth' } })).toEqual({
      v: 2,
      zoom: 2,
      car: { seat: 1, mic: 'bluetooth' },
    });
    expect(mergeSettings('capture_prefs', 'broken', { car: { mic: 'phone' } })).toEqual({
      v: 1,
      car: { mic: 'phone' },
    });
  });

  test('null works inside an object too', () => {
    const stored = { v: 1, car: { mic: 'bluetooth', read_reminders: true } };
    const merged = mergeSettings('capture_prefs', stored, { car: { mic: null } });
    expect(merged).toEqual({ v: 1, car: { read_reminders: true } });
    expect(readSettings('capture_prefs', merged).car.mic).toBe('phone');
  });

  test('a list is replaced as a whole', () => {
    expect(mergeSettings('time_prefs', { v: 1, work_days: [1, 2] }, { work_days: [3] })).toEqual({
      v: 1,
      work_days: [3],
    });
  });
});

describe('settings.update', () => {
  test.each<[string, unknown]>([
    ['general', { location_city: 'Giza', location_lat: 30.01, location_lng: 31.21 }],
    ['general', { location_city: null, location_lat: null, location_lng: null }],
    ['general', { religious_features_enabled: false }],
    ['time_prefs', { work_days: [1], work_hours: [] }],
    // A restaurant closes after midnight.
    ['time_prefs', { work_hours: [{ days: [5], start: '17:00', end: '02:00' }] }],
    ['planning_prefs', { weekly_review_slot: { weekday: 6, anchor: 'time', time: '10:00' } }],
    ['notify_prefs', { quiet_hours: 'off' }],
    ['notify_prefs', { quiet_hours: null }],
    ['shell_prefs', { today_dismissals: { card: null } }],
    ['ai_prefs', { debug_bodies: false }],
    ['ai_prefs', { autonomy_suggested_at: '2026-12-20T10:00:00Z' }],
    ['capture_prefs', { car: { mic: 'bluetooth', bt_device_ids: ['a'] } }],
  ])('%s accepts %j', (group, patch) => {
    expect(accepts(group, patch)).toBe(true);
  });

  test.each<[string, unknown]>([
    // Half a place, or one that is too exact.
    ['general', { location_lat: 30.01 }],
    ['general', { location_lat: 30.01, location_lng: null }],
    ['general', { location_lat: 30.0123, location_lng: 31.21 }],
    ['general', { location_lat: 91, location_lng: 31.21 }],
    ['general', { time_prefs: {} }],
    ['time_prefs', {}],
    // Calculated from the work days (D-097).
    ['time_prefs', { weekend_days: [5] }],
    ['time_prefs', { work_days: [] }],
    ['time_prefs', { work_days: [1, 1] }],
    ['time_prefs', { work_days: [7] }],
    ['time_prefs', { work_hours: [{ days: [1], start: '9:00', end: '17:00' }] }],
    ['time_prefs', { work_hours: [{ days: [1], start: '09:00', end: '24:00' }] }],
    ['time_prefs', { work_hours: [{ days: [1], start: '09:00', end: '09:00' }] }],
    ['time_prefs', { v: 2 }],
    ['planning_prefs', { energy_profile: ['high'] }],
    ['planning_prefs', { weekly_review_slot: { weekday: 6, anchor: 'time' } }],
    ['notify_prefs', { long_content_channels: ['email', 'email'] }],
    ['religious_prefs', { features: {} }],
    ['religious_prefs', { features: { music: true } }],
    ['religious_prefs', { ramadan_profile: { per_workspace: { shop: [] } } }],
    ['shell_prefs', { today_dismissals: {} }],
    // Only after a fresh sign-in.
    ['ai_prefs', { debug_bodies: true }],
    ['security_prefs', { app_lock: false }],
    ['feature_flags', { flags: { x: true } }],
    ['toString', {}],
  ])('%s refuses %j', (group, patch) => {
    expect(accepts(group, patch)).toBe(false);
  });

  // The server runs this same command, so the check holds there too. Whether the two decimals are a city of the
  // bundled list is checked on the device (packages/i18n may not be read by core).
  test('[F5.6-AC8] a device fix is refused; a city with its zone is accepted (D-042)', () => {
    expect(
      accepts('general', {
        location_city: 'eg-aswan',
        location_lat: 24.0889123,
        location_lng: 32.8998456,
      }),
    ).toBe(false);
    expect(
      accepts('general', {
        location_city: 'ae-dubai',
        location_lat: 25.08,
        location_lng: 55.31,
        timezone: 'Asia/Dubai',
      }),
    ).toBe(true);
  });

  test.each(Object.entries(SETTINGS_GROUPS.security_prefs))('never changes %s', (name, field) => {
    const patch = { [name]: field.default };
    expect(groupPatchSchema('security_prefs').safeParse(patch).success).toBe(false);
  });
});

describe('[F5.6-AC4] the Jumuʿah block is never shorter than the 15 min before Dhuhr', () => {
  test('settings.update still takes 0–240 minutes, as apps that are not updated yet upload them', () => {
    expect(accepts('religious_prefs', { jumuah_block_min: 5 })).toBe(true);
    expect(accepts('religious_prefs', { jumuah_block_min: 0 })).toBe(true);
    expect(accepts('religious_prefs', { jumuah_block_min: 240 })).toBe(true);
    expect(accepts('religious_prefs', { jumuah_block_min: 241 })).toBe(false);
  });

  test('an old app uploading 5 is stored as 15, and 45 as 45', () => {
    const stored = mergeSettings('religious_prefs', { v: 1 }, { jumuah_block_min: 5 });
    expect(stored).toEqual({ v: 1, jumuah_block_min: 15 });
    expect(readSettings('religious_prefs', stored).jumuah_block_min).toBe(15);
    expect(mergeSettings('religious_prefs', stored, { jumuah_block_min: 45 })).toEqual({
      v: 1,
      jumuah_block_min: 45,
    });
    // Null still goes back to the default.
    expect(mergeSettings('religious_prefs', stored, { jumuah_block_min: null })).toEqual({ v: 1 });
  });

  test('a row stored before the floor reads as 15, not as the default', () => {
    expect(readSettings('religious_prefs', { jumuah_block_min: 5 }).jumuah_block_min).toBe(15);
    expect(readSettings('religious_prefs', { jumuah_block_min: 0 }).jumuah_block_min).toBe(15);
    expect(readSettings('religious_prefs', { jumuah_block_min: 45 }).jumuah_block_min).toBe(45);
    expect(readSettings('religious_prefs', {}).jumuah_block_min).toBe(60);
    expect(readSettings('religious_prefs', { jumuah_block_min: 300 }).jumuah_block_min).toBe(60);
  });
});
