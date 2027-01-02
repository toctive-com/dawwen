// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { givenRow, SESSION_USER } from '../commands/given.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { resolveUpload } from '../commands/registry.js';
import { DEVICE_ROWS } from '../sync/rows.js';
import { BRIEF_COMMANDS, markBriefPlayed } from './commands.js';
import { BRIEF_LISTENED_MAX, briefHolds, briefPlayedFloor } from './row.js';
import { briefRuns } from './contract.js';

const NOW = '2026-12-29T06:30:00.000Z';

async function setUp() {
  const bench = createMemoryBench();
  const stranger = bench.newId();
  const [mine, theirs] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    for (const [id, user_id] of [
      [mine, bench.session.userId],
      [theirs, stranger],
    ] as const) {
      await repo.insert('briefs', {
        id,
        user_id,
        date: '2026-12-29',
        locale: 'ar',
        audio_object_key: `tts/${id}.mp3`,
        status: 'ready',
      });
    }
  });
  const run = (args: unknown, issuedAt?: string) =>
    bench.transact((repo) =>
      executeCommand(markBriefPlayed, args as never, {
        repo,
        session: bench.session,
        now: new Date(NOW),
        issuedAt: issuedAt === undefined ? undefined : new Date(issuedAt),
      }),
    );
  const row = (id: string) => bench.transact((repo) => repo.get('briefs', id));
  return { mine, theirs, run, row };
}

describe('brief.markPlayed (F5.2 Behavior 6, T5.2-01)', () => {
  test('runs offline and is in the inventory with its task', () => {
    expect(BRIEF_COMMANDS.every(({ clientCallable }) => clientCallable)).toBe(true);
    expect(
      OFFLINE_INVENTORY.filter(({ task }) => task === 'T5.2-01').map(({ name }) => name),
    ).toEqual(['brief.markPlayed']);
  });

  test('the given rows of the runs belong to the user of the session that runs them', () => {
    const session = {
      tenantId: '01900000-0000-7000-8000-000000000001',
      userId: '01900000-0000-7000-8000-000000000002',
    };
    const given = Object.values(briefRuns(NOW))
      .flat()
      .filter((run) => 'given' in run);
    expect(given.length).toBeGreaterThan(0);
    for (const run of given) {
      expect(run.row['user_id']).toBe(SESSION_USER);
      expect(givenRow(run.row, session)).toEqual({ ...run.row, user_id: session.userId });
    }
  });

  test('a device may not set a column that only the worker writes', () => {
    const id = '01900000-0000-7000-8000-00000000b101';
    for (const column of ['status', 'audio_object_key']) {
      expect(() =>
        resolveUpload(
          { name: 'brief.markPlayed', v: 1, args: { id, listened_ms: 0, [column]: 'x' } },
          { briefs: ['status', 'audio_object_key'] },
        ),
      ).toThrow(CommandError);
    }
  });

  test('the first play sets the moment the owner played it and what was heard', async () => {
    const { mine, run, row } = await setUp();
    await run({ id: mine, listened_ms: 12_000 }, '2026-12-29T06:10:00.000Z');
    expect(await row(mine)).toMatchObject({
      played_at: '2026-12-29T06:10:00.000Z',
      listened_ms: 12_000,
    });
  });

  test('an earlier play that syncs later moves the moment back, and a shorter one keeps what was heard', async () => {
    const { mine, run, row } = await setUp();
    await run({ id: mine, listened_ms: 90_000 });
    const changes = await run({ id: mine, listened_ms: 5_000 }, '2026-12-29T06:01:00.000Z');
    expect(changes).toHaveLength(1);
    expect(await row(mine)).toMatchObject({
      played_at: '2026-12-29T06:01:00.000Z',
      listened_ms: 90_000,
    });
    await expect(run({ id: mine, listened_ms: 90_000 })).resolves.toEqual([]);
  });

  test('[F5.2] a clock set back to 1970 plays the brief at its floor, the UTC midnight before its day', async () => {
    const { mine, run, row } = await setUp();
    expect(briefPlayedFloor('2026-12-29')).toBe('2026-12-28T00:00:00.000Z');
    await run({ id: mine, listened_ms: 1_000 }, '1970-01-01T00:00:00.000Z');
    expect(await row(mine)).toMatchObject({ played_at: '2026-12-28T00:00:00.000Z' });
  });

  test("another user's brief is not found, also within the tenant, and nothing changes", async () => {
    const { theirs, run, row } = await setUp();
    await expect(run({ id: theirs, listened_ms: 1 })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    expect(await row(theirs)).toMatchObject({ played_at: null, listened_ms: 0 });
  });

  test.each([
    ['a negative position', { listened_ms: -1 }],
    ['more than an hour', { listened_ms: BRIEF_LISTENED_MAX + 1 }],
    ['a position that is no whole number', { listened_ms: 0.5 }],
    ['another column', { listened_ms: 0, status: 'ready' }],
  ])('refuses %s', async (_, change) => {
    const { mine, run } = await setUp();
    await expect(run({ id: mine, ...change })).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
  });

  test('has no undo', () => {
    expect(markBriefPlayed.invert).toBeUndefined();
  });

  test('the device row holds the CHECKs of the table', () => {
    const row = {
      date: '2026-12-29',
      status: 'ready',
      audio_object_key: 'tts/x.mp3',
      played_at: null,
      listened_ms: 0,
    };
    expect(briefHolds(row)).toBe(true);
    expect(briefHolds({ ...row, listened_ms: 1 })).toBe(false);
    expect(briefHolds({ ...row, audio_object_key: null })).toBe(false);
    expect(briefHolds({ ...row, status: 'text_only', audio_object_key: null })).toBe(true);
    const played = { ...row, listened_ms: 1 };
    expect(briefHolds({ ...played, played_at: '2026-12-28T00:00:00.000Z' })).toBe(true);
    expect(briefHolds({ ...played, played_at: '2026-12-27T23:59:59.999Z' })).toBe(false);
    expect(
      DEVICE_ROWS.briefs.safeParse({
        id: '01900000-0000-7000-8000-00000000b101',
        tenant_id: '01900000-0000-7000-8000-000000000001',
        user_id: '01900000-0000-7000-8000-000000000002',
        date: '2026-12-29',
        locale: 'ar',
        status: 'ready',
        created_at: NOW,
        updated_at: NOW,
      }).success,
    ).toBe(false);
  });
});
