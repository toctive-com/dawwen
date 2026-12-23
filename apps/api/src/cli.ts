// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm dawwen <command>` in a checkout, `node dist/cli.js <command>` in the api image. Reads the environment of the API.
import { parseEnv } from '@dawwen/core';
import { createAuthDatabase } from '@dawwen/db';
import { runAdmin } from './auth/admin.js';
import { createHasher } from './auth/secrets.js';
import { envSchema } from './env.js';

const env = parseEnv(envSchema, process.env);
const db = createAuthDatabase(env.AUTH_DATABASE_URL, { max: 1, onError: () => undefined });
try {
  process.exitCode = await runAdmin(process.argv.slice(2), {
    db,
    hasher: env.AUTH_HASH_KEY && createHasher(env.AUTH_HASH_KEY),
    clock: () => new Date(),
    print: (line) => process.stdout.write(`${line}\n`),
  });
} finally {
  await db.close();
}
