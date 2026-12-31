// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { expect, test } from 'vitest';
import { SpeechService } from './speech.service.js';

const session: DeviceSession = { tenantId: 't', userId: 'u', deviceId: 'd' };

/** A database whose only answer is the role of the user: any other query fails the test. */
const withRole = (role: 'owner' | 'member') =>
  ({
    withTenant: (_: unknown, work: (tx: unknown) => Promise<unknown>) =>
      work({
        select: () => ({ from: () => ({ where: () => Promise.resolve([{ role }]) }) }),
        execute: () => {
          throw new Error('the database was used past the owner check');
        },
      }),
  }) as unknown as Database;

const serviceOf = (role: 'owner' | 'member') =>
  new SpeechService(withRole(role), { clock: () => new Date(), newId: () => 'id' });

test('without a master key, the owner gets 503 and nothing past the owner check runs', async () => {
  const service = serviceOf('owner');
  await expect(service.setKey(session, 'google', 'fake-key-for-tests')).rejects.toMatchObject({
    code: 'E_UNAVAILABLE',
  });
  await expect(service.test(session, 'google')).rejects.toMatchObject({ code: 'E_UNAVAILABLE' });
});

test('a member gets 403 first, whether or not the server has a master key', async () => {
  const service = serviceOf('member');
  await expect(service.setKey(session, 'google', 'fake-key-for-tests')).rejects.toMatchObject({
    code: 'E_FORBIDDEN',
  });
  await expect(service.test(session, 'google')).rejects.toMatchObject({ code: 'E_FORBIDDEN' });
});
