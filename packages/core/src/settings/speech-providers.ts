// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import type { Json } from '../commands/repo.js';
import { azureRegionSchema, mergeSettings } from './groups.js';
import { lockSettings } from './row.js';

const plain = z.strictObject({ enabled: z.boolean() });

/**
 * Turns a direct speech provider on or off (F0.9, T0.9-09), and sets the region of Azure. Only the API runs it, for the
 * owner, next to the key it keeps in `tenant_secrets`; so it is never queued offline. `settings.update` refuses these
 * fields, because the server routes speech by them.
 */
export const setSpeechProvider = defineCommand({
  name: 'settings.setSpeechProvider',
  v: 1,
  clientCallable: false,
  args: z.discriminatedUnion('provider', [
    plain.extend({ provider: z.literal('elevenlabs') }),
    plain.extend({ provider: z.literal('google') }),
    plain.extend({ provider: z.literal('soniox') }),
    plain.extend({ provider: z.literal('azure'), region: azureRegionSchema.nullable().optional() }),
  ]),
  touches: { user_settings: ['ai_prefs'] },
  run: async (context, args) => {
    const { provider, enabled } = args;
    // Without a region, Azure keeps the one it has.
    const change: Record<string, Json> =
      'region' in args && args.region !== undefined
        ? { enabled, region: args.region }
        : { enabled };
    const { id, ai_prefs } = await lockSettings(context);
    await context.update('user_settings', id, {
      ai_prefs: mergeSettings('ai_prefs', ai_prefs, { speech_providers: { [provider]: change } }),
    });
  },
});
