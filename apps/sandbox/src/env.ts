// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

/** The sandbox never receives secrets (02-architecture §8.1.2). */
export const envSchema = z.object({
  SANDBOX_LANE: z.enum(['short', 'long']).default('short').meta({
    description: 'Which spool this container serves: short notes, or meetings and long files.',
  }),
});

export type Env = z.infer<typeof envSchema>;
