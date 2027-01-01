// SPDX-License-Identifier: AGPL-3.0-only
// The energy profile presets of F5.5 and the reading of a profile that Settings → Workday & energy shows (T0.9-04).
import { describe, expect, test } from 'vitest';
import { readSettings } from '../settings/groups.js';
import {
  ENERGY_PRESETS,
  type EnergyLevel,
  energyPresetOf,
  energyProfileSchema,
  energySpans,
} from './energy.js';

const at = (profile: readonly EnergyLevel[], hours: number[]) => hours.map((hour) => profile[hour]);
const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, index) => from + index);

describe('the presets', () => {
  test.each(Object.entries(ENERGY_PRESETS))('%s is a valid profile of 24 hours', (_, profile) => {
    expect(energyProfileSchema.safeParse(profile).success).toBe(true);
  });

  test('«عادي»: high 10–13, low 14–16, medium for the rest of 09–21, off outside', () => {
    const usual = ENERGY_PRESETS.usual;
    expect(at(usual, range(0, 9))).toEqual(Array(9).fill('off'));
    expect(at(usual, [9, 13, 16, 20])).toEqual(['medium', 'medium', 'medium', 'medium']);
    expect(at(usual, range(10, 13))).toEqual(['high', 'high', 'high']);
    expect(at(usual, [14, 15])).toEqual(['low', 'low']);
    expect(at(usual, range(21, 24))).toEqual(['off', 'off', 'off']);
  });

  test('«صباحي»: high 08–12, medium 12–14, low 14–16, medium 16–19, low 19–22', () => {
    expect(energySpans(ENERGY_PRESETS.morning)).toEqual([
      { from: 8, to: 12, level: 'high' },
      { from: 12, to: 14, level: 'medium' },
      { from: 14, to: 16, level: 'low' },
      { from: 16, to: 19, level: 'medium' },
      { from: 19, to: 22, level: 'low' },
    ]);
  });

  test('«بالليل»: low 09–12, medium 12–20, high 20 to midnight', () => {
    expect(energySpans(ENERGY_PRESETS.night)).toEqual([
      { from: 9, to: 12, level: 'low' },
      { from: 12, to: 20, level: 'medium' },
      { from: 20, to: 24, level: 'high' },
    ]);
  });

  test('cannot be changed by a reader', () => {
    expect(Object.isFrozen(ENERGY_PRESETS.usual)).toBe(true);
  });
});

describe('energyPresetOf', () => {
  test('[T0.9-04] a fresh user has the «عادي» profile', () => {
    const { energy_profile } = readSettings('planning_prefs', null);
    expect(energy_profile).toEqual(ENERGY_PRESETS.usual);
    expect(energyPresetOf(energy_profile)).toBe('usual');
  });

  test('names each preset, and none for a profile changed by one hour', () => {
    expect(energyPresetOf(ENERGY_PRESETS.morning)).toBe('morning');
    expect(energyPresetOf(ENERGY_PRESETS.night)).toBe('night');
    const custom = [...ENERGY_PRESETS.usual];
    custom[22] = 'low';
    expect(energyPresetOf(custom)).toBeUndefined();
  });
});

describe('energySpans', () => {
  test('a day that is all off has no span', () => {
    expect(energySpans(Array<EnergyLevel>(24).fill('off'))).toEqual([]);
  });

  test('a run that reaches midnight ends at 24, and one hour is a span of its own', () => {
    const profile = Array<EnergyLevel>(24).fill('off');
    profile[0] = 'low';
    profile.fill('high', 22, 24);
    expect(energySpans(profile)).toEqual([
      { from: 0, to: 1, level: 'low' },
      { from: 22, to: 24, level: 'high' },
    ]);
  });
});

test('the stored profile refuses a day of 23 hours or an unknown level', () => {
  expect(energyProfileSchema.safeParse(Array(23).fill('low')).success).toBe(false);
  expect(energyProfileSchema.safeParse([...Array<string>(23).fill('low'), 'tired']).success).toBe(
    false,
  );
});
