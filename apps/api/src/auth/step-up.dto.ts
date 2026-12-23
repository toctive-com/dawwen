// SPDX-License-Identifier: AGPL-3.0-only
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class StepUpCodeDto extends createZodDto(
  z.strictObject({ code: z.string().regex(/^\d{6}$/) }).meta({ id: 'StepUpCode' }),
) {}

export class StepUpProofDto extends createZodDto(
  z
    .object({
      level: z.union([z.literal(1), z.literal(2)]),
      expires_at: z.iso
        .datetime()
        .describe('Until then this device may make changes of this level'),
    })
    .meta({ id: 'StepUpProof' }),
) {}

export class NewDeviceRevokeDto extends createZodDto(
  z
    .strictObject({
      token: z.string().max(200).describe('From the deep link of the new-device alert'),
    })
    .meta({ id: 'NewDeviceRevoke' }),
) {}
