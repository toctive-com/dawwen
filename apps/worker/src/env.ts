// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

export const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the application role.',
    example: 'postgres://dawwen_app:dawwen_app@localhost:54329/dawwen',
  }),
  AI_FAKE: z.stringbool().default(false).meta({
    description: 'Use deterministic fake AI providers: no network, no cost.',
    example: '1',
  }),
});

export type Env = z.infer<typeof envSchema>;
