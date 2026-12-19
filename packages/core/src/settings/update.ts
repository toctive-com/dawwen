// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { addressGenderSchema, localeSchema, numeralsSchema, themeSchema } from '../enums.js';

const timeZoneSchema = z.string().refine((zone) => {
  // An offset such as "+02:00" does not know about summer time.
  if (!/^[A-Za-z]/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
});

/** Changes only the given fields of one group (02-architecture §2.14.2). T0.5-17 adds the other groups. */
export const updateSettings = defineCommand({
  name: 'settings.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    group: z.literal('general'),
    patch: z
      .strictObject({
        locale: localeSchema.optional(),
        timezone: timeZoneSchema.optional(),
        numerals: numeralsSchema.optional(),
        theme: themeSchema.optional(),
        /** Null: no answer, so the wording is neutral (D-101). */
        address_gender: addressGenderSchema.nullable().optional(),
      })
      .refine((patch) => Object.keys(patch).length > 0),
  }),
  touches: { user_settings: ['locale', 'timezone', 'numerals', 'theme', 'address_gender'] },
  run: async ({ session, find, update }, { patch }) => {
    const [settings] = await find('user_settings', { user_id: session.userId });
    if (typeof settings?.['id'] !== 'string') {
      throw new CommandError('E_NOT_FOUND', ['user_settings']);
    }
    await update('user_settings', settings['id'], patch);
  },
});
