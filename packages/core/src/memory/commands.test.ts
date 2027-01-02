// SPDX-License-Identifier: AGPL-3.0-only
// The commands of the facts about people (F3.6, F4.4 Behavior 5). They are online-only: devices never hold the whole
// table, so they run here on a small Repo of `memory_facts` alone; packages/db runs them on Postgres with its CHECKs.
import { describe, expect, test } from 'vitest';
import type { AnyCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS } from '../commands/registry.js';
import type { Repo, Row } from '../commands/repo.js';
import { acceptFact, editFact, forgetFact, MEMORY_COMMANDS, rejectFact } from './commands.js';

const session = {
  tenantId: '01900000-0000-7000-8000-000000000001',
  userId: '01900000-0000-7000-8000-000000000002',
};
const OTHER_USER = '01900000-0000-7000-8000-000000000003';
const FACT = (n: number) => `01900000-0000-7000-8000-0000000fac${n.toString(16).padStart(2, '0')}`;
const now = new Date('2027-01-02T10:00:00.000Z');

function factsRepo(rows: Row[]): Repo {
  const find = (id: string) => rows.find((row) => row['id'] === id);
  return {
    get: (table, id) => {
      if (table !== 'memory_facts') throw new TypeError(table);
      const row = find(id);
      return Promise.resolve(row ? { ...row } : undefined);
    },
    find: () => Promise.reject(new TypeError('not needed')),
    insert: () => Promise.reject(new TypeError('not needed')),
    update: (_table, id, patch) => {
      Object.assign(find(id) ?? {}, patch);
      return Promise.resolve();
    },
  };
}

const fact = (n: number, more: Row = {}): Row => ({
  id: FACT(n),
  user_id: session.userId,
  fact: 'بتفضّل التواصل على الإيميل',
  sensitivity: 'normal',
  ai_use_allowed: false,
  status: 'suggested',
  decided_at: null,
  deleted_at: null,
  ...more,
});

async function run(rows: Row[], command: AnyCommand, args: Record<string, unknown>) {
  return executeCommand(command, args, { repo: factsRepo(rows), session, now });
}

const refusal = async (work: Promise<unknown>) => {
  const error: unknown = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof CommandError)) throw new Error('It was not refused');
  return [error.code, ...error.fields];
};

describe('the commands of facts about people (F3.6, D-052, D-090)', () => {
  test('they are commands of the product, and online only: devices hold only a projection', () => {
    for (const command of MEMORY_COMMANDS) {
      expect(COMMANDS).toContain(command);
      expect(command.clientCallable).toBe(false);
      expect(OFFLINE_INVENTORY.map(({ name }) => name)).not.toContain(command.name);
    }
  });

  test('accept and reject decide a suggestion once', async () => {
    const rows = [fact(1), fact(2)];
    await run(rows, acceptFact, { id: FACT(1) });
    await run(rows, rejectFact, { id: FACT(2) });
    expect(rows).toMatchObject([
      { status: 'accepted', decided_at: now.toISOString() },
      { status: 'rejected', decided_at: now.toISOString() },
    ]);
    // Again: no change. The other way: refused.
    expect(await run(rows, acceptFact, { id: FACT(1) })).toEqual([]);
    expect(await run(rows, rejectFact, { id: FACT(2) })).toEqual([]);
    expect(await refusal(run(rows, rejectFact, { id: FACT(1) }))).toEqual([
      'E_STATUS_TRANSITION',
      'status',
    ]);
    expect(await refusal(run(rows, acceptFact, { id: FACT(2) }))).toEqual([
      'E_STATUS_TRANSITION',
      'status',
    ]);
  });

  test('a suggestion that names health, religion or politics is never accepted', async () => {
    const rows = [fact(1, { fact: 'عنده سكر' })];
    expect(await refusal(run(rows, acceptFact, { id: FACT(1) }))).toEqual([
      'E_INVALID_ARGS',
      'fact',
      'sensitive',
    ]);
    expect(rows[0]).toMatchObject({ status: 'suggested' });
  });

  test('edit changes an accepted fact; a normal fact cannot become sensitive by an edit', async () => {
    const rows = [fact(1, { status: 'accepted' }), fact(2)];
    await run(rows, editFact, { id: FACT(1), fact: '  بتفضّل الواتساب  ' });
    expect(rows[0]).toMatchObject({ fact: 'بتفضّل الواتساب' });
    expect(await refusal(run(rows, editFact, { id: FACT(1), fact: 'بيروح الكنيسة' }))).toEqual([
      'E_INVALID_ARGS',
      'fact',
      'sensitive',
    ]);
    expect(await refusal(run(rows, editFact, { id: FACT(2), fact: 'بيحب الشاي' }))).toEqual([
      'E_STATUS_TRANSITION',
      'status',
    ]);
    expect(await refusal(run(rows, editFact, { id: FACT(1), fact: '   ' }))).toEqual([
      'E_INVALID_ARGS',
      'fact',
    ]);
  });

  test('editing a sensitive fact keeps it sensitive and clears its AI opt-in (D-102)', async () => {
    const rows = [
      fact(1, {
        fact: 'عنده سكر',
        sensitivity: 'sensitive',
        status: 'accepted',
        ai_use_allowed: true,
      }),
    ];
    await run(rows, editFact, { id: FACT(1), fact: 'عنده سكر من النوع التاني' });
    expect(rows[0]).toMatchObject({
      fact: 'عنده سكر من النوع التاني',
      sensitivity: 'sensitive',
      ai_use_allowed: false,
    });
  });

  test("forget removes any fact; a forgotten or another user's fact is not found", async () => {
    const rows = [
      fact(1, { status: 'accepted' }),
      fact(2, { sensitivity: 'sensitive', status: 'accepted', ai_use_allowed: true }),
      fact(3, { user_id: OTHER_USER }),
    ];
    await run(rows, forgetFact, { id: FACT(1) });
    await run(rows, forgetFact, { id: FACT(2) });
    expect(rows).toMatchObject([
      { deleted_at: now.toISOString() },
      { deleted_at: now.toISOString(), ai_use_allowed: false },
      { deleted_at: null },
    ]);
    for (const command of [acceptFact, rejectFact, forgetFact]) {
      for (const id of [FACT(1), FACT(3), FACT(9)]) {
        expect(await refusal(run(rows, command, { id }))).toEqual(['E_NOT_FOUND', 'memory_facts']);
      }
    }
  });
});
