// SPDX-License-Identifier: AGPL-3.0-only
import { uploadRequestSchema, uploadResponseSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class UploadRequestDto extends createZodDto(uploadRequestSchema.meta({ id: 'Upload' })) {}

export class UploadResponseDto extends createZodDto(
  uploadResponseSchema.meta({ id: 'UploadOutcomes' }),
) {}

export const syncTokenSchema = z
  .object({
    token: z.string().meta({ description: 'A JWT for PowerSync alone (`aud=powersync`)' }),
    expires_at: z.iso.datetime().meta({ description: 'When PowerSync stops accepting it' }),
  })
  .meta({ id: 'SyncToken' });

export class SyncTokenDto extends createZodDto(syncTokenSchema) {}
