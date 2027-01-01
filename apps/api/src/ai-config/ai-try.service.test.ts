// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import type { Database } from '@dawwen/db';
import { describe, expect, test } from 'vitest';
import { ApiError } from '../problem/api-error.js';
import { AiTryService } from './ai-try.service.js';

const session: Pick<DeviceSession, 'tenantId' | 'userId' | 'deviceId'> = {
  tenantId: 't',
  userId: 'u',
  deviceId: 'd',
};

/** An owner with no settings of its own; nothing else of the database is reachable. */
const db = {
  withTenant: (_: unknown, work: (tx: unknown) => Promise<unknown>) => {
    // The first read is the role of the user; the next, the tenant's settings of the task.
    const answers: unknown[][] = [[{ role: 'owner' }], []];
    const tx = {
      select: () => ({ from: () => ({ where: () => Promise.resolve(answers.shift() ?? []) }) }),
    };
    return work(tx);
  },
} as unknown as Database;

const service = (options: { apiKey?: string; fake?: boolean }) =>
  new AiTryService(db, {
    ...options,
    env: {},
    clock: () => new Date('2026-12-31T10:00:00Z'),
    onError: () => undefined,
  });

describe('AiTryService', () => {
  test('without an AI key and without AI_FAKE, a try answers E_UNAVAILABLE before reading anything else', async () => {
    const refused = service({}).run(session, {
      task_key: 'text.cleanup',
      model: 'openai/gpt-6-luna',
      sample_id: 'cleanup-fillers',
    });
    await expect(refused).rejects.toBeInstanceOf(ApiError);
    await expect(refused).rejects.toMatchObject({ code: 'E_UNAVAILABLE' });
  });

  test('an unknown sample is refused by field, before the catalog is read', async () => {
    await expect(
      service({ fake: true }).run(session, {
        task_key: 'extract.items',
        model: 'openai/gpt-6-luna',
        sample_id: 'cleanup-fillers',
      }),
    ).rejects.toMatchObject({ code: 'E_INVALID_REQUEST', options: { fields: ['sample_id'] } });
  });
});
