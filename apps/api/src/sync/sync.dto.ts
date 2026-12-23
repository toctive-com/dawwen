// SPDX-License-Identifier: AGPL-3.0-only
import { uploadRequestSchema, uploadResponseSchema } from '@dawwen/core';
import { createZodDto } from 'nestjs-zod';

export class UploadRequestDto extends createZodDto(uploadRequestSchema.meta({ id: 'Upload' })) {}

export class UploadResponseDto extends createZodDto(
  uploadResponseSchema.meta({ id: 'UploadOutcomes' }),
) {}
