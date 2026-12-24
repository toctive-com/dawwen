// SPDX-License-Identifier: AGPL-3.0-only
import { localeSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const deviceChangeSchema = z
  .strictObject({
    locale: localeSchema.meta({ description: 'The language of the app on this device' }),
  })
  .meta({ id: 'DeviceChange' });

export class DeviceChangeDto extends createZodDto(deviceChangeSchema) {}
