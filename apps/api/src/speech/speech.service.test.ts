// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { expect, test } from 'vitest';
import { SpeechService } from './speech.service.js';

const session: DeviceSession = { tenantId: 't', userId: 'u', deviceId: 'd' };

test('without a master key, no key is stored or tested, and the database is not touched', async () => {
  const db = {
    withTenant: () => {
      throw new Error('the database was used');
    },
  } as unknown as Database;
  const service = new SpeechService(db, { clock: () => new Date(), newId: () => 'id' });
  expect(() => service.setKey(session, 'google', 'fake-key-for-tests')).toThrow(
    expect.objectContaining({ code: 'E_UNAVAILABLE' }) as Error,
  );
  await expect(service.test(session, 'google')).rejects.toMatchObject({ code: 'E_UNAVAILABLE' });
});
