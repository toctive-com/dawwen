// SPDX-License-Identifier: AGPL-3.0-only
import {
  captureKindSchema,
  devicePlatformSchema,
  formFactorSchema,
  localeSchema,
} from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const deviceChangeSchema = z
  .strictObject({
    locale: localeSchema.meta({ description: 'The language of the app on this device' }),
  })
  .meta({ id: 'DeviceChange' });

export class DeviceChangeDto extends createZodDto(deviceChangeSchema) {}

const deviceSchema = z
  .object({
    id: z.uuid(),
    platform: devicePlatformSchema,
    form_factor: formFactorSchema,
    app_version: z.string().nullable(),
    scope: z
      .enum(['full', 'capture'])
      .describe('`full`: a signed-in app; `capture`: a watch or share credential'),
    capture_kind: captureKindSchema.nullable(),
    last_seen_at: z.iso.datetime().nullable(),
    created_at: z.iso.datetime(),
    restricted_until: z.iso
      .datetime()
      .nullable()
      .describe('Until then this device cannot export or delete the account (D-109)'),
    is_current: z.boolean().describe('The device that asks'),
  })
  .meta({ id: 'Device' });

export class DeviceListDto extends createZodDto(
  z.object({ devices: z.array(deviceSchema) }).meta({ id: 'DeviceList' }),
) {}
