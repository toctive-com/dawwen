// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineCommand } from './define.js';
import { oldClientSetSchema, recordOldClients } from './old-clients.js';
import { COMMANDS } from './registry.js';

const options = { release: 'baseline', commit: 'a'.repeat(40), buildId: 'web-0' };

const rename = defineCommand({
  name: 'test.rename',
  v: 2,
  clientCallable: true,
  args: z.strictObject({ name: z.string() }),
  upcast: { 1: (args) => ({ name: (args as { title: string }).title }) },
  touches: {},
  run: () => Promise.resolve(),
});
const online = defineCommand({
  name: 'test.online',
  v: 1,
  clientCallable: false,
  args: z.strictObject({}),
  touches: {},
  run: () => Promise.resolve(),
});

describe('[F0.7-AC18] the recorded command set of a release', () => {
  test('has every clientCallable command of the registry, and only those', () => {
    const set = recordOldClients(options);
    const offline = COMMANDS.filter(({ clientCallable }) => clientCallable).map(({ name }) => name);
    expect([...new Set(set.commands.map(({ name }) => name))].sort()).toEqual(offline.sort());
    expect(oldClientSetSchema.parse(set)).toEqual(set);
  });

  test('keeps the accepted runs in order, then the older versions, and leaves out what the command refuses', () => {
    const runs = {
      'test.rename': [
        { name: 'first', args: { name: 'a' }, after: [] },
        { name: 'refused', args: { name: 5 } },
        { name: 'second', args: { name: 'b' }, after: [] },
      ],
    };
    const uploads = [{ name: 'test.rename', v: 1, args: { title: 'c' }, becomes: { name: 'c' } }];
    const set = recordOldClients(options, [rename, online], runs, uploads);
    expect(set.commands).toEqual([
      { name: 'test.rename', v: 2, args: { name: 'a' }, source: 'COMMAND_RUNS: first' },
      { name: 'test.rename', v: 2, args: { name: 'b' }, source: 'COMMAND_RUNS: second' },
      { name: 'test.rename', v: 1, args: { title: 'c' }, source: 'OLD_UPLOADS' },
    ]);
  });

  test('writes the given rows of every command first, and only uploads the commands', () => {
    const row = { id: '01900000-0000-7000-8000-00000000d001', name: 'x' };
    const runs = {
      'test.rename': [
        { name: 'holds a row', given: 'workspaces', row },
        { name: 'first', args: { name: 'a' }, after: [] },
      ],
    };
    const set = recordOldClients(options, [rename], runs, []);
    expect(set.given).toEqual([{ table: 'workspaces', row, source: 'COMMAND_RUNS: holds a row' }]);
    expect(set.commands.map(({ source }) => source)).toEqual(['COMMAND_RUNS: first']);
    // A set without given rows, such as the baseline, has no list.
    expect(
      recordOldClients(options, [rename], { 'test.rename': runs['test.rename'].slice(1) }, []),
    ).not.toHaveProperty('given');
  });

  test('fails for a clientCallable command without an accepted run, and for a wrong release name', () => {
    expect(() => recordOldClients(options, [rename], {}, [])).toThrow(
      /test.rename has no accepted run/,
    );
    expect(() => recordOldClients({ ...options, release: 'latest' })).toThrow();
  });
});
