// SPDX-License-Identifier: AGPL-3.0-only
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { publicJwkSchema } from './keys.js';

export const jwksSchema = z
  .object({
    keys: z.array(publicJwkSchema.extend({ alg: z.literal('RS256'), use: z.literal('sig') })),
  })
  .meta({ id: 'Jwks' });

export class JwksDto extends createZodDto(jwksSchema) {}
