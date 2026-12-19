// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { z } from 'zod';
import { createApp } from './app.js';
import { envSchema } from './env.js';

const env = envSchema.safeParse(process.env);
if (env.success) {
  const app = await createApp();
  await app.listen(env.data.PORT, env.data.HOST);
} else {
  console.error(`Invalid environment:\n${z.prettifyError(env.error)}`);
  process.exitCode = 1;
}
