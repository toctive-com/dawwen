// SPDX-License-Identifier: AGPL-3.0-only
import { LOG_LEVELS } from '@dawwen/observability';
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
  LOG_LEVEL: z
    .enum(LOG_LEVELS)
    .default('info')
    .meta({ description: 'Least important log lines to write.' }),
  ENVIRONMENT: z
    .enum(['development', 'staging', 'production'])
    .default('development')
    .meta({ description: 'Where this runs. Labels traces and metrics.' }),
  OTLP_ENDPOINT: z
    .url({ protocol: /^https?$/ })
    .optional()
    .meta({
      description:
        'Address of the OpenTelemetry collector. Empty: traces and metrics are not sent.',
    }),
});

export type Env = z.infer<typeof envSchema>;
