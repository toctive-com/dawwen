// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

export const envSchema = z.object({
  HOST: z.string().default('0.0.0.0').meta({ description: 'Address to listen on.' }),
  // Digits only: coercion would also accept "0x10" and "1e3".
  PORT: z
    .string()
    .regex(/^\d+$/)
    .default('8080')
    .transform(Number)
    .pipe(z.int().min(1).max(65535))
    .meta({ description: 'Public HTTP port.' }),
  AI_FAKE: z.stringbool().default(false).meta({
    description: 'Use deterministic fake AI providers: no network, no cost.',
    example: '1',
  }),
});

export type Env = z.infer<typeof envSchema>;
