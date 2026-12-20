// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import type { Repo } from '../index.js';
import { COMMAND_CONTRACT, COMMAND_RUNS, REPO_CONTRACT } from './contract.js';
import { COMMANDS } from './registry.js';

test.each([...REPO_CONTRACT, ...COMMAND_CONTRACT])('$name', async ({ run }) => {
  await run(createMemoryBench());
});

test('every command that runs offline has its runs', () => {
  const offline = COMMANDS.filter(({ clientCallable }) => clientCallable).map(({ name }) => name);
  expect(Object.keys(COMMAND_RUNS).sort()).toEqual(offline.sort());
  for (const runs of Object.values(COMMAND_RUNS)) expect(runs.length).toBeGreaterThan(0);
});

/** The names of the cases that fail. */
async function failures(wrap: (repo: Repo) => Repo): Promise<string[]> {
  const failed: string[] = [];
  for (const { name, run } of [...REPO_CONTRACT, ...COMMAND_CONTRACT]) {
    await run(createMemoryBench(wrap)).catch(() => failed.push(name));
  }
  return failed;
}

describe('the contract notices a Repo that', () => {
  test.each<[string, string, (repo: Repo) => Repo]>([
    [
      'stores booleans as numbers, like SQLite',
      'values of every type come back as they were written',
      (repo) => ({
        ...repo,
        get: async (...input) => {
          const row = await repo.get(...input);
          return row && { ...row, pulse_enabled: Number(row['pulse_enabled']) };
        },
      }),
    ],
    [
      'writes a row again instead of refusing it',
      'a refused insert says why, and the transaction goes on',
      (repo) => ({ ...repo, insert: (...input) => repo.insert(...input).catch(() => undefined) }),
    ],
    [
      'ignores a condition',
      'find compares all the given columns, also with null, a moment, a number and a boolean',
      (repo) => ({
        ...repo,
        find: (table, { pulse_enabled: _ignored, ...where }) => repo.find(table, where),
      }),
    ],
    [
      'does not touch updated_at',
      'an update changes only the given columns, and null empties one',
      (repo) => ({
        ...repo,
        get: async (...input) => {
          const row = await repo.get(...input);
          return row && { ...row, updated_at: row['created_at'] ?? null };
        },
      }),
    ],
    [
      'forgets an update',
      'settings.update',
      (repo) => ({ ...repo, update: () => Promise.resolve() }),
    ],
  ])('%s', async (_what, name, wrap) => {
    expect(await failures(wrap)).toContain(name);
  });
});
