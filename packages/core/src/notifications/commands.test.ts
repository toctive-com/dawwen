// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { AnyCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { givenRow, SESSION_USER } from '../commands/given.js';
import type { Json } from '../commands/repo.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { resolveUpload } from '../commands/registry.js';
import {
  dismissNotification,
  NOTIFICATION_COMMANDS,
  NOTIFICATIONS_READ_MAX,
  readNotifications,
} from './commands.js';
import { notificationRuns } from './contract.js';

async function setUp() {
  const bench = createMemoryBench();
  const stranger = bench.newId();
  const [mine, theirs] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    for (const [id, user_id] of [
      [mine, bench.session.userId],
      [theirs, stranger],
    ] as const) {
      await repo.insert('notifications', {
        id,
        user_id,
        kind: 'reminder',
        title: 'ابعت الفاتورة',
        dedupe_key: `reminder:${id}`,
        status: 'sent',
      });
    }
  });
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, {
        repo,
        session: bench.session,
        now: new Date('2026-12-29T09:00:00.000Z'),
      }),
    );
  const row = (id: string) => bench.transact((repo) => repo.get('notifications', id));
  return { mine, theirs, run, row };
}

describe('the commands of the notification inbox (F4.3 Behavior 8, T4.3-09)', () => {
  test('both run offline and are in the inventory with their task', () => {
    expect(NOTIFICATION_COMMANDS.every(({ clientCallable }) => clientCallable)).toBe(true);
    expect(
      OFFLINE_INVENTORY.filter(({ task }) => task === 'T4.3-09').map(({ name }) => name),
    ).toEqual(NOTIFICATION_COMMANDS.map(({ name }) => name));
  });

  test('the given rows of the runs belong to the user of the session that runs them', () => {
    const session = {
      tenantId: '01900000-0000-7000-8000-000000000001',
      userId: '01900000-0000-7000-8000-000000000002',
    };
    const given = Object.values(notificationRuns('2026-12-29T09:00:00.000Z'))
      .flat()
      .filter((run) => 'given' in run);
    expect(given.length).toBeGreaterThan(0);
    for (const run of given) {
      expect(run.row['user_id']).toBe(SESSION_USER);
      expect(givenRow(run.row, session)).toEqual({ ...run.row, user_id: session.userId });
    }
  });

  test('a device may not set a column that only the server writes', () => {
    const uploads: [string, Json][] = [
      ['notification.read', { ids: ['01900000-0000-7000-8000-00000000cf01'], kind: 'x' }],
      ['notification.dismiss', { id: '01900000-0000-7000-8000-00000000cf01', title: 'x' }],
    ];
    for (const [name, args] of uploads) {
      expect(() =>
        resolveUpload({ name, v: 1, args }, { notifications: ['kind', 'title'] }),
      ).toThrow(CommandError);
    }
  });

  test('reading sets the moment and the status', async () => {
    const { mine, run, row } = await setUp();
    await run(readNotifications, { ids: [mine] });
    expect(await row(mine)).toMatchObject({ read_at: '2026-12-29T09:00:00.000Z', status: 'read' });
  });

  test("another user's notification is not found, also within the tenant, and nothing changes", async () => {
    const { mine, theirs, run, row } = await setUp();
    for (const work of [
      () => run(readNotifications, { ids: [mine, theirs] }),
      () => run(dismissNotification, { id: theirs }),
    ]) {
      await expect(work()).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    }
    expect(await row(mine)).toMatchObject({ read_at: null, status: 'sent' });
    expect(await row(theirs)).toMatchObject({ read_at: null, status: 'sent' });
  });

  test('"mark all read" takes up to the most ids that a command holds', async () => {
    const { mine, run } = await setUp();
    await expect(
      run(readNotifications, { ids: Array.from({ length: NOTIFICATIONS_READ_MAX }, () => mine) }),
    ).resolves.toHaveLength(1);
  });

  test('neither can be undone: they have no inverse', () => {
    expect(readNotifications.invert).toBeUndefined();
    expect(dismissNotification.invert).toBeUndefined();
  });
});
