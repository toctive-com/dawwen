// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import { type FeatureFlag, featureFlagSchema } from '../flags.js';
import { mergeSettings, readSettings } from './groups.js';
import { lockSettings } from './row.js';

/** Says for every feature whether it is on. `stored` is the column `feature_flags`; tests can overrule it. */
export function readFlags(
  stored: unknown,
  overrule: Partial<Record<FeatureFlag, boolean>> = {},
): Record<FeatureFlag, boolean> {
  const { flags } = readSettings('feature_flags', stored);
  return Object.fromEntries(
    featureFlagSchema.options.map((flag) => [flag, overrule[flag] ?? flags[flag] ?? false]),
  ) as Record<FeatureFlag, boolean>;
}

/** The user is the owner of the tenant, as long as a tenant has one user (§2.13). Online only: an unfinished feature may not work on the device that asks for it. */
export const setFlag = defineCommand({
  name: 'settings.setFlag',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ flag: featureFlagSchema, on: z.boolean() }),
  touches: { user_settings: ['feature_flags'] },
  run: async (context, { flag, on }) => {
    const { id, feature_flags } = await lockSettings(context);
    await context.update('user_settings', id, {
      feature_flags: mergeSettings('feature_flags', feature_flags, { flags: { [flag]: on } }),
    });
  },
});
