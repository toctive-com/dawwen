// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import { defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { localeSchema } from '../enums.js';

/**
 * The language of one device, for what the server sends to it (E0 §T0.3-04): a change of the language in the app writes
 * `user_settings.locale` for every device and this for the one that changed it. `devices` is not on devices, so the
 * API runs it, with the id of the signed-in device.
 */
export const setDeviceLocale = defineCommand({
  name: 'devices.setLocale',
  v: 1,
  clientCallable: false,
  args: z.strictObject({ device_id: z.uuid(), locale: localeSchema }),
  touches: { devices: ['locale'] },
  run: async ({ session, lock, update }, { device_id, locale }) => {
    const device = await lock('devices', device_id);
    // Another user's device of the same tenant is as unknown as a missing one.
    if (device?.['user_id'] !== session.userId) throw new CommandError('E_NOT_FOUND', ['devices']);
    await update('devices', device_id, { locale });
  },
});
