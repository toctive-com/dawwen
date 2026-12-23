// SPDX-License-Identifier: AGPL-3.0-only
// The settings that `settings.update` refuses (02-architecture §2.14.2): whoever holds an unlocked phone could turn off
// the app lock or turn on the logging of model inputs. Each change needs a fresh step-up (§4.2, T0.4-17).
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import type { Json } from '../commands/repo.js';
import { groupPatchSchema, mergeSettings } from './groups.js';
import { lockSettings } from './row.js';

/**
 * Changes `security_prefs`. Level 2 once the account has a passkey or a second device, Level 1 before (§4.2); the strong
 * factor for new devices is always Level 2 (D-109), because it decides what a mailbox alone can do.
 */
export const updateSecurity = defineCommand({
  name: 'settings.updateSecurity',
  v: 1,
  clientCallable: false,
  stepUp: ({ patch }) => (Object.hasOwn(patch, 'new_device_strong_factor') ? 2 : 'adaptive'),
  args: z.strictObject({ patch: groupPatchSchema('security_prefs', { guarded: true }) }),
  touches: { user_settings: ['security_prefs'] },
  run: async (context, { patch }) => {
    const { id, security_prefs } = await lockSettings(context);
    await context.update('user_settings', id, {
      security_prefs: mergeSettings(
        'security_prefs',
        security_prefs,
        patch as Record<string, Json>,
      ),
    });
  },
});

/** Keeps what is sent to the models for a week (D-030). Turning it off needs nothing: `settings.update` does it. */
export const enableDebugBodies = defineCommand({
  name: 'settings.enableDebugBodies',
  v: 1,
  clientCallable: false,
  stepUp: 2,
  args: z.strictObject({}),
  touches: { user_settings: ['ai_prefs'] },
  run: async (context) => {
    const { id, ai_prefs } = await lockSettings(context);
    await context.update('user_settings', id, {
      ai_prefs: mergeSettings('ai_prefs', ai_prefs, { debug_bodies: true }),
    });
  },
});
