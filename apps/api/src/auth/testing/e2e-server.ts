// SPDX-License-Identifier: AGPL-3.0-only
// The API for the end-to-end tests of the apps (apps/mobile/e2e): a migrated database in Docker, mails in memory and a
// clock that tests can move past the limits. Never part of a deployment: `pnpm --filter @dawwen/api e2e:server`.
//
// A second port, for the tests only, answers:
//   POST /users {email, locale}   adds an owner to the test tenant
//   GET  /mails?to=<email>        the mails sent to that address, newest last
//   POST /clock {minutes}         moves the clock of the API forward
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import { createAuthDatabase, createDatabase, migrate, schema } from '@dawwen/db';
import { createMemoryMailer } from '@dawwen/notify';
import { testId } from '@dawwen/testing';
import { startPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { z } from 'zod';
import { createApp } from '../../app.js';
import { createTokenKeys, generateSigningKeys } from '../keys.js';
import { addUser } from './stack.js';

const API_PORT = Number(process.env['PORT'] ?? '8080');
const CONTROL_PORT = Number(process.env['E2E_CONTROL_PORT'] ?? '8089');
const WEB_ORIGIN = process.env['WEB_ORIGIN'] ?? 'http://localhost:8081';
const TENANT = testId(901);

const postgres = await startPostgres();
const { ownerUrl, appUrl, authUrl } = await postgres.createDatabase();
await migrate(ownerUrl);
const owner = drizzle(ownerUrl);
await owner.insert(schema.tenants).values({ id: TENANT, name: 'e2e' });

let offsetMs = 0;
const mailer = createMemoryMailer();
const app = await createApp({
  auth: {
    keys: await createTokenKeys(await generateSigningKeys()),
    mailer,
    clock: () => new Date(Date.now() + offsetMs),
    db: createAuthDatabase(authUrl, { max: 4, onError: () => undefined }),
    webOrigin: WEB_ORIGIN,
    hashKey: randomBytes(32),
  },
  database: createDatabase(appUrl, { max: 4, onError: () => undefined }),
});
await app.listen(API_PORT, '127.0.0.1');

const userSchema = z.object({ email: z.email(), locale: z.enum(['ar', 'en']).default('en') });
const clockSchema = z.object({ minutes: z.number().int().min(0) });
let users = 0;

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  let text = '';
  for await (const chunk of request) text += String(chunk);
  return text ? JSON.parse(text) : {};
}

const control = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const answer = (status: number, body?: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  void (async () => {
    if (request.method === 'GET' && url.pathname === '/mails') {
      const to = url.searchParams.get('to');
      answer(
        200,
        mailer.sent.filter((mail) => mail.to === to),
      );
    } else if (request.method === 'POST' && url.pathname === '/users') {
      const { email, locale } = userSchema.parse(await bodyOf(request));
      users += 1;
      await addUser(owner, TENANT, testId(1000 + users), email);
      await owner.update(schema.users).set({ locale }).where(eq(schema.users.email, email));
      answer(201);
    } else if (request.method === 'POST' && url.pathname === '/clock') {
      offsetMs += clockSchema.parse(await bodyOf(request)).minutes * 60_000;
      answer(204);
    } else {
      answer(404);
    }
  })().catch((error: unknown) => {
    answer(400, { error: String(error) });
  });
});
control.listen(CONTROL_PORT, '127.0.0.1');

async function stop(): Promise<void> {
  control.close();
  await app.close();
  await owner.$client.end();
  await postgres.stop();
  process.exit(0);
}
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
