// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import type { Json } from '../commands/repo.js';
import { addressGenderSchema, localeSchema, numeralsSchema, themeSchema } from '../enums.js';
import { groupPatchSchema, mergeSettings, type SettingsGroup } from './groups.js';
import { lockSettings } from './row.js';

export const timeZoneSchema = z.string().refine((zone) => {
  // An offset such as "+02:00" does not know about summer time.
  if (!/^[A-Za-z]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
});

/** Two decimals: enough for the prayer times, too little to find somebody (D-042). */
const coordinateSchema = (limit: number) =>
  z
    .number()
    .min(-limit)
    .max(limit)
    .refine((degrees) => Number(degrees.toFixed(2)) === degrees);

const general = z
  .strictObject({
    locale: localeSchema.optional(),
    timezone: timeZoneSchema.optional(),
    numerals: numeralsSchema.optional(),
    theme: themeSchema.optional(),
    /** Null: no answer, so the wording is neutral (D-101). */
    address_gender: addressGenderSchema.nullable().optional(),
    location_city: z.string().trim().min(1).max(200).nullable().optional(),
    location_lat: coordinateSchema(90).nullable().optional(),
    location_lng: coordinateSchema(180).nullable().optional(),
    /** The main switch. Each feature has its own one in `religious_prefs.features` (D-038). */
    religious_features_enabled: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0)
  // One without the other would be a place where the user is not.
  .refine(({ location_lat: lat, location_lng: lng }) => kindOf(lat) === kindOf(lng), {
    path: ['location_lat'],
  });

const kindOf = (degrees: number | null | undefined) =>
  typeof degrees === 'number' ? 'set' : degrees;

const group = <G extends SettingsGroup>(name: G) =>
  z.strictObject({ group: z.literal(name), patch: groupPatchSchema(name) });

/**
 * Changes only the given fields of one group (02-architecture §2.14.2), so that changes of two devices both survive.
 * `security_prefs` and `feature_flags` are missing on purpose: an offline device may not change them.
 */
export const updateSettings = defineCommand({
  name: 'settings.update',
  v: 1,
  clientCallable: true,
  args: z.discriminatedUnion('group', [
    z.strictObject({ group: z.literal('general'), patch: general }),
    group('time_prefs'),
    group('planning_prefs'),
    group('notify_prefs'),
    group('religious_prefs'),
    group('ai_prefs'),
    group('capture_prefs'),
    group('portfolio_prefs'),
    group('shell_prefs'),
  ]),
  touches: {
    user_settings: [
      'locale',
      'timezone',
      'numerals',
      'theme',
      'address_gender',
      'location_city',
      'location_lat',
      'location_lng',
      'religious_features_enabled',
      'time_prefs',
      'planning_prefs',
      'notify_prefs',
      'religious_prefs',
      'ai_prefs',
      'capture_prefs',
      'portfolio_prefs',
      'shell_prefs',
    ],
  },
  run: async (context, args) => {
    const { id, ...settings } = await lockSettings(context);
    if (args.group === 'general') return context.update('user_settings', id, args.patch);
    const patch = args.patch as Record<string, Json>;
    await context.update('user_settings', id, {
      [args.group]: mergeSettings(args.group, settings[args.group], patch),
    });
  },
});
