// SPDX-License-Identifier: AGPL-3.0-only
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const healthSchema = z.object({ status: z.literal('ok') }).meta({ id: 'Health' });

export class HealthDto extends createZodDto(healthSchema) {}
