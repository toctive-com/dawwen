// SPDX-License-Identifier: AGPL-3.0-only
import 'reflect-metadata';
import { parseEnv } from '@dawwen/core';
import { createApp } from './app.js';
import { envSchema } from './env.js';

const env = parseEnv(envSchema, process.env);
const app = await createApp();
await app.listen(env.PORT, env.HOST);
