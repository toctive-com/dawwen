// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the notification commands (T4.3-09): their runs for COMMAND_RUNS, and the cases of reading and
// dismissing. `commands/contract.ts` takes both, so that every Repo runs them: the memory one, SQLite on devices and
// Postgres. A notification belongs to a user, so the runs give theirs with `SESSION_USER`.
import type { AnyCommand, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { SESSION_USER } from '../commands/given.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { dismissNotification, NOTIFICATIONS_READ_MAX, readNotifications } from './commands.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. */
const NOTIFICATION = (n: number) =>
  `01900000-0000-7000-8000-00000000cf${n.toString(16).padStart(2, '0')}`;
const UNKNOWN = NOTIFICATION(0xff);

/** A reminder of the session's user, sent, as the server synced it down. */
const givenNotification = (n: number): GivenRun => ({
  name: 'holds a sent reminder',
  given: 'notifications',
  row: {
    id: NOTIFICATION(n),
    user_id: SESSION_USER,
    kind: 'reminder',
    title: 'ابعت الفاتورة للمورد',
    dedupe_key: `reminder:${NOTIFICATION(n)}`,
    status: 'sent',
    sent_at: '2026-12-18T08:00:00.000Z',
  },
});

/** For every notification command: what it must change, given the `now` of the runs. */
export const notificationRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'notification.read': [
    givenNotification(1),
    givenNotification(2),
    {
      name: 'marks both read, once each',
      args: { ids: [NOTIFICATION(2), NOTIFICATION(1), NOTIFICATION(2)] },
      after: [
        { read_at: moment, status: 'read' },
        { read_at: moment, status: 'read' },
      ],
    },
    { name: 'changes nothing the second time', args: { ids: [NOTIFICATION(1)] }, after: [] },
    { name: 'refuses no notification', args: { ids: [] } },
    { name: 'refuses an id that is no uuid', args: { ids: ['nope'] } },
    {
      name: 'refuses more than one command holds',
      args: { ids: Array.from({ length: NOTIFICATIONS_READ_MAX + 1 }, () => UNKNOWN) },
    },
  ],
  'notification.dismiss': [
    givenNotification(3),
    {
      name: 'dismisses it, and it counts as read',
      args: { id: NOTIFICATION(3) },
      after: [{ status: 'dismissed', read_at: moment }],
    },
    { name: 'changes nothing the second time', args: { id: NOTIFICATION(3) }, after: [] },
    { name: 'refuses no id', args: {} },
    { name: 'refuses a list', args: { id: [UNKNOWN] } },
  ],
});

const moment = '2026-12-29T09:00:00.000Z';
const later = '2026-12-29T10:00:00.000Z';

function check(actual: unknown, expected: unknown, what: string) {
  if (isSame(actual as Json, expected as Json)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

/** Notifications of the bench's user, as the server synced them down: one per given status. */
async function notificationsOf(bench: ContractBench, statuses: readonly string[]) {
  const ids = statuses.map(() => bench.newId());
  await bench.transact(async (repo) => {
    for (const [index, status] of statuses.entries()) {
      const id = ids[index] ?? '';
      await repo.insert('notifications', {
        id,
        user_id: bench.session.userId,
        kind: 'reminder',
        title: 'كلم المحاسب',
        dedupe_key: `reminder:${id}`,
        status,
        sent_at: status === 'queued' ? null : moment,
      });
    }
  });
  return ids;
}

const run = (bench: ContractBench, command: AnyCommand, args: Json, at: string) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date(at) }),
  );

const stateOf = (bench: ContractBench, id: string) =>
  bench.transact(async (repo) => {
    const row: Row = (await repo.get('notifications', id)) ?? {};
    return { status: row['status'] ?? null, read_at: row['read_at'] ?? null };
  });

export const notificationCases = (): ContractCase[] => [
  {
    name: '[F4.3] reading marks every notification read once, and leaves a dismissed one dismissed',
    run: async (bench) => {
      const [sent, queued, dismissed] = await notificationsOf(bench, [
        'sent',
        'queued',
        'dismissed',
      ]);
      const ids = [sent ?? '', queued ?? '', dismissed ?? ''];
      // Twice the same id, in upper case as some platforms write it: once each, in the order of the ids.
      const changes = await run(
        bench,
        readNotifications,
        { ids: [...ids, (sent ?? '').toUpperCase()] },
        moment,
      );
      check(
        changes.map(({ entity_id }) => entity_id),
        [...ids].sort(),
        'one change per notification, in the order of the ids',
      );
      check(await stateOf(bench, sent ?? ''), { status: 'read', read_at: moment }, 'the sent one');
      check(
        await stateOf(bench, queued ?? ''),
        { status: 'read', read_at: moment },
        'the queued one',
      );
      check(
        await stateOf(bench, dismissed ?? ''),
        { status: 'dismissed', read_at: moment },
        'the dismissed one',
      );
      // Read again later: the first moment stays.
      check(
        (await run(bench, readNotifications, { ids }, later)).length,
        0,
        'changes the second time',
      );
      check(
        await stateOf(bench, sent ?? ''),
        { status: 'read', read_at: moment },
        'after the second time',
      );
    },
  },
  {
    name: '[F4.3] dismissing takes a notification out of the unread ones, once',
    run: async (bench) => {
      const [unread, read] = await notificationsOf(bench, ['sent', 'sent']);
      await run(bench, readNotifications, { ids: [read ?? ''] }, moment);
      await run(bench, dismissNotification, { id: unread ?? '' }, later);
      await run(bench, dismissNotification, { id: read ?? '' }, later);
      check(
        await stateOf(bench, unread ?? ''),
        { status: 'dismissed', read_at: later },
        'the unread one',
      );
      check(
        await stateOf(bench, read ?? ''),
        { status: 'dismissed', read_at: moment },
        'the read one',
      );
      check((await run(bench, dismissNotification, { id: read ?? '' }, later)).length, 0, 'again');
    },
  },
  {
    name: '[F4.3] a notification that the device does not hold is not found, and nothing changes',
    run: async (bench) => {
      const [held] = await notificationsOf(bench, ['sent']);
      for (const work of [
        () => run(bench, readNotifications, { ids: [held ?? '', bench.newId()] }, moment),
        () => run(bench, dismissNotification, { id: bench.newId() }, moment),
      ]) {
        const error = await work().then(
          () => undefined,
          (reason: unknown) => reason,
        );
        check(
          error instanceof CommandError ? error.code : 'no CommandError',
          'E_NOT_FOUND',
          'error',
        );
      }
      check(await stateOf(bench, held ?? ''), { status: 'sent', read_at: null }, 'the held one');
    },
  },
];
