// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import { executeCommand } from '../commands/execute.js';
import { readFlags, setFlag } from './flags.js';

test('an unfinished feature is off until somebody turns it on', () => {
  expect(new Set(Object.values(readFlags({ v: 1 })))).toEqual(new Set([false]));
  const stored = { v: 1, flags: { 'extract.facts': true, 'gone.feature': true } };
  const flags = readFlags(stored, { 'extract.energy': true });
  expect(flags).toMatchObject({ 'extract.facts': true, 'extract.energy': true });
  expect(flags).not.toHaveProperty('gone.feature');
  expect(readFlags(stored, { 'extract.facts': false })['extract.facts']).toBe(false);
});

test('settings.setFlag changes one flag', async () => {
  const { session, transact } = createMemoryBench();
  const set = (flag: string, on: boolean) =>
    transact((repo) =>
      executeCommand(
        setFlag,
        { flag: flag as 'extract.facts', on },
        { repo, session, now: new Date() },
      ),
    );
  await set('extract.facts', true);
  const [change] = await set('extract.energy', true);
  expect(readFlags(change?.after['feature_flags'])).toMatchObject({
    'extract.facts': true,
    'extract.energy': true,
    'extract.time_logs': false,
  });
  await expect(set('gone.feature', true)).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
});
