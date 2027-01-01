// SPDX-License-Identifier: AGPL-3.0-only
// What the planner and the rest of E5 read from `user_settings` (E5 F5.1, T5.1-01; 02-architecture §2.2, §2.14.2).
// The groups and their defaults are those of `core/settings`: this file only reads them and says which values are in
// force, such as a religious feature that is on only while the master switch is on too (D-038). E5 has no settings of
// its own. Pure: the same row always gives the same answer, and no row, or a wrong value in it, gives the defaults.
import { type GroupSettings, readSettings } from '../settings/groups.js';
import { latitudeSchema, locationCitySchema, longitudeSchema } from '../settings/location.js';
import { effectiveWorkWeek } from '../settings/work-week.js';

type PlanningSettings = GroupSettings<'planning_prefs'>;
type ReligiousSettings = GroupSettings<'religious_prefs'>;

/** `prayer_anchors`, `prayer_display`, `jumuah_block`, `ramadan_mode`, `habit_templates`, `ramadan_stats`. */
export type ReligiousFeature = keyof ReligiousSettings['features'];
export type RamadanMode = ReligiousSettings['ramadan_mode'];

/**
 * The columns of `user_settings` that are read here. Any of them may be missing, or hold what an older or newer app
 * wrote: such a value counts as not set.
 */
export interface PrefsRow {
  time_prefs?: unknown;
  planning_prefs?: unknown;
  religious_prefs?: unknown;
  religious_features_enabled?: unknown;
  location_city?: unknown;
  location_lat?: unknown;
  location_lng?: unknown;
}

export interface PlanningPrefs extends Omit<
  PlanningSettings,
  'brief_days' | 'focus_pause_at_prayer'
> {
  /** The days with a brief and a scheduled plan, in the order of the week. Not set: the user's work days. */
  brief_days: number[];
  /** A focus session pauses at the adhan only while the prayer anchors are in force too. */
  focus_pause_at_prayer: boolean;
}

export interface ReligiousPrefs extends Omit<ReligiousSettings, 'features' | 'ramadan_mode'> {
  /** The master switch, `religious_features_enabled`. Null (the onboarding question is not answered yet) is off. */
  enabled: boolean;
  /** Each feature in force: the master switch and its own flag of `religious_prefs.features` are both on. */
  features: Record<ReligiousFeature, boolean>;
  /** `off` while Ramadan mode is not in force, so the setting itself is only read when it counts (F7.2). */
  ramadan_mode: RamadanMode;
  /** What the planner blocks out of the day (F5.1 Behavior 3, AC 11). */
  blocks: {
    /** A buffer after each prayer, and the iftar block in Ramadan. */
    prayers: boolean;
    /** The Jumu'ah block on Friday instead of the Dhuhr buffer. It is a prayer block, so it needs those too. */
    jumuah: boolean;
  };
}

/** The city that the prayer times are for. Only the city leaves the device, never a GPS fix (D-042). */
export interface PrefsLocation {
  /** `location_city`. Null: not chosen yet. */
  city: string | null;
  /** The city's centroid, both coordinates or none: one without the other is no place. */
  centroid: { lat: number; lng: number } | null;
}

export interface Prefs {
  planning: PlanningPrefs;
  religious: ReligiousPrefs;
  location: PrefsLocation;
}

const ownValue = (row: PrefsRow | null | undefined, column: keyof PrefsRow): unknown =>
  row !== null && typeof row === 'object' && Object.hasOwn(row, column) ? row[column] : undefined;

/** The religious settings in force. Without an answer to the onboarding question, nothing religious is on. */
export function readReligiousPrefs(row: PrefsRow | null | undefined): ReligiousPrefs {
  const {
    features: flags,
    ramadan_mode,
    ...rest
  } = readSettings('religious_prefs', ownValue(row, 'religious_prefs'));
  // Only a real `true`: a string "true" from a broken client is not an answer.
  const enabled = ownValue(row, 'religious_features_enabled') === true;
  const features = Object.fromEntries(
    Object.entries(flags).map(([feature, on]) => [feature, enabled && on]),
  ) as Record<ReligiousFeature, boolean>;
  return {
    ...rest,
    enabled,
    features,
    ramadan_mode: features.ramadan_mode ? ramadan_mode : 'off',
    blocks: {
      prayers: features.prayer_anchors,
      jumuah: features.prayer_anchors && features.jumuah_block,
    },
  };
}

/** The planning settings in force, with the days of the brief resolved from the user's work week. */
export function readPlanningPrefs(row: PrefsRow | null | undefined): PlanningPrefs {
  const { brief_days, focus_pause_at_prayer, ...rest } = readSettings(
    'planning_prefs',
    ownValue(row, 'planning_prefs'),
  );
  const time = readSettings('time_prefs', ownValue(row, 'time_prefs'));
  const week = Array.from({ length: 7 }, (_, index) => (time.week_start + index) % 7);
  return {
    ...rest,
    // An empty list is kept: the user wants no brief on any day.
    brief_days:
      brief_days === null
        ? effectiveWorkWeek(time).work_days
        : week.filter((day) => brief_days.includes(day)),
    focus_pause_at_prayer: focus_pause_at_prayer && readReligiousPrefs(row).features.prayer_anchors,
  };
}

/** The user's city and its centroid. A value that the settings would refuse counts as not set. */
export function readLocation(row: PrefsRow | null | undefined): PrefsLocation {
  const city = locationCitySchema.safeParse(ownValue(row, 'location_city'));
  const lat = latitudeSchema.safeParse(ownValue(row, 'location_lat'));
  const lng = longitudeSchema.safeParse(ownValue(row, 'location_lng'));
  return {
    city: city.success ? city.data : null,
    centroid: lat.success && lng.success ? { lat: lat.data, lng: lng.data } : null,
  };
}

/** Everything that E5 reads from one `user_settings` row. */
export function readPrefs(row: PrefsRow | null | undefined): Prefs {
  return {
    planning: readPlanningPrefs(row),
    religious: readReligiousPrefs(row),
    location: readLocation(row),
  };
}
