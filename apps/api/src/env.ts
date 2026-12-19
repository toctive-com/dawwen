// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

export const envSchema = z.object({
  HOST: z.string().default('0.0.0.0').meta({ description: 'Address to listen on.' }),
  PORT: z.coerce
    .number()
    .int()
    .min(0)
    .max(65535)
    .default(8080)
    .meta({ description: 'Public HTTP port.' }),
  AI_FAKE: z.stringbool().default(false).meta({
    description: 'Use deterministic fake AI providers: no network, no cost.',
    example: '1',
  }),
});

export type Env = z.infer<typeof envSchema>;
