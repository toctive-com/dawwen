// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';

export const envSchema = z.object({
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8080),
});

export type Env = z.infer<typeof envSchema>;
