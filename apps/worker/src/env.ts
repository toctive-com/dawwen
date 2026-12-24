// SPDX-License-Identifier: AGPL-3.0-only
import { LOG_LEVELS } from '@dawwen/observability';
import { z } from 'zod';

export const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the application role.',
    example: 'postgres://dawwen_app:dawwen_app@localhost:54329/dawwen',
  }),
  OPS_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the role for retention and other nightly jobs.',
    example: 'postgres://dawwen_ops:dawwen_ops@localhost:54329/dawwen',
  }),
  MEDIA_SPOOL_DIR: z.string().startsWith('/').default('/spool').meta({
    description:
      'The file spool shared with the sandbox containers: `short/` and `long/`, each with `in/` and `out/`.',
  }),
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
