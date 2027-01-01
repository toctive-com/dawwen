// SPDX-License-Identifier: AGPL-3.0-only
// The energy profile (E5 F5.5 Behavior 1): one level per hour of the day, 0–23, in the user's zone, stored in
// `planning_prefs.energy_profile` (02-architecture §2.14.2). The planner puts demanding work in the `high` hours and
// light work in the `low` ones; `off` hours get no work. The presets are the ones onboarding and Settings → Workday &
// energy (T0.9-04) offer; a profile that matches none of them is a custom one.
import { z } from 'zod';

export const ENERGY_LEVELS = ['high', 'medium', 'low', 'off'] as const;
export type EnergyLevel = (typeof ENERGY_LEVELS)[number];

export const HOURS_PER_DAY = 24;
export const energyProfileSchema = z.array(z.enum(ENERGY_LEVELS)).length(HOURS_PER_DAY);
export type EnergyProfile = readonly EnergyLevel[];

/** From the first hour to the one before `to`, each with its level. */
type Stretch = readonly [from: number, to: number, level: EnergyLevel];

/** A profile from its stretches; an hour that none names is `off`. */
function profileOf(stretches: readonly Stretch[]): EnergyProfile {
  const profile = Array<EnergyLevel>(HOURS_PER_DAY).fill('off');
  for (const [from, to, level] of stretches) profile.fill(level, from, to);
  return Object.freeze(profile);
}

/**
 * The presets of F5.5, each inside its waking hours:
 * - `usual` «عادي»: high 10–13, low 14–16, medium for the rest of the default work hours 09–21 (the default profile);
 * - `morning` «صباحي»: high 08–12, medium 12–14, low 14–16, medium 16–19, low 19–22;
 * - `night` «بالليل»: low 09–12, medium 12–20, high 20–24 (F5.5 leaves 17–20 open; it stays medium).
 */
export const ENERGY_PRESETS = {
  usual: profileOf([
    [9, 21, 'medium'],
    [10, 13, 'high'],
    [14, 16, 'low'],
  ]),
  morning: profileOf([
    [8, 12, 'high'],
    [12, 14, 'medium'],
    [14, 16, 'low'],
    [16, 19, 'medium'],
    [19, 22, 'low'],
  ]),
  night: profileOf([
    [9, 12, 'low'],
    [12, 20, 'medium'],
    [20, 24, 'high'],
  ]),
} as const satisfies Record<string, EnergyProfile>;
export type EnergyPreset = keyof typeof ENERGY_PRESETS;
export const ENERGY_PRESET_NAMES = Object.keys(ENERGY_PRESETS) as EnergyPreset[];

/** The preset that a profile is, or undefined for a custom one. */
export function energyPresetOf(profile: EnergyProfile): EnergyPreset | undefined {
  return ENERGY_PRESET_NAMES.find((name) =>
    ENERGY_PRESETS[name].every((level, hour) => profile[hour] === level),
  );
}

export interface EnergySpan {
  /** The first hour, 0–23. */
  from: number;
  /** The hour after the last one, 1–24: 24 is midnight at the end of the day. */
  to: number;
  level: EnergyLevel;
}

/** The profile as runs of hours with the same level, in the order of the day, without the `off` ones. */
export function energySpans(profile: EnergyProfile): EnergySpan[] {
  const spans: EnergySpan[] = [];
  profile.forEach((level, hour) => {
    const last = spans.at(-1);
    if (last && last.level === level && last.to === hour) last.to = hour + 1;
    else spans.push({ from: hour, to: hour + 1, level });
  });
  return spans.filter(({ level }) => level !== 'off');
}
