// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  type AnyCommand,
  checkOldUploads,
  type CommandEnvelope,
  COMMANDS,
  defineCommand,
  type ErrorCode,
  isKeptRejection,
  isTooOld,
  type Json,
  keepRejected,
  OLD_UPLOADS,
  type OldUpload,
  parseArgs,
  type RejectedCommand,
  replayRejected,
  resolveUpload,
} from '../index.js';

// Version 1 had `text`, version 2 `title`, and version 3 wants a list of tags.
const base = {
  name: 'notes.add',
  v: 3,
  clientCallable: true,
  args: z.strictObject({ id: z.string(), title: z.string(), tags: z.array(z.string()) }),
  touches: { notes: ['title', 'tags'] },
  run: () => Promise.resolve(),
} as const;
const upcast = {
  1: (args: Json) => {
    const { text, ...rest } = args as { text: string };
    return { ...rest, title: text.trim() };
  },
  2: (args: Json) => ({ ...(args as object), tags: [] }),
};
const addNote = defineCommand({ ...base, upcast }) as AnyCommand;
const resolve = (v: number, args: Json) =>
  resolveUpload({ name: 'notes.add', v, args }, { notes: ['owner'] }, [addNote]);

describe('[F0.5-AC12] commands of older apps', () => {
  test.each<[number, Json]>([
    [1, { id: 'n1', text: ' لبن ' }],
    [2, { id: 'n1', title: 'لبن' }],
    [3, { id: 'n1', title: 'لبن', tags: [] }],
  ])('version %i becomes the current one', (v, args) => {
    const resolved = resolve(v, args);
    expect(resolved).toEqual({ command: addNote, args: { id: 'n1', title: 'لبن', tags: [] } });
    expect(parseArgs(addNote, resolved.args)).toEqual(resolved.args);
  });

  test.each<[number, Json, string]>([
    [0, {}, 'E_UNKNOWN_COMMAND'],
    [4, {}, 'E_UNKNOWN_COMMAND'],
    [1.5, {}, 'E_UNKNOWN_COMMAND'],
    [1, null, 'E_INVALID_ARGS'],
    [1, { id: 'n1' }, 'E_INVALID_ARGS'],
    [1, { id: 'n1', text: 'x', owner: 'me' }, 'E_SERVER_OWNED'],
  ])('version %j with %j is refused', (v, args, code) => {
    expect(() => resolve(v, args)).toThrow(code);
  });

  test.each([
    { 1: upcast[1] },
    { 3: upcast[2] },
    { 0: upcast[1], 1: upcast[1], 2: upcast[2] },
    { '02': upcast[2] },
  ])('a gap in the versions is found when the command is defined', (broken) => {
    expect(() => defineCommand({ ...base, upcast: broken })).toThrow('upcast');
  });

  test('an upgrade does not change what was uploaded', () => {
    const args = { id: 'n1', text: 'x' };
    const rename = defineCommand({
      ...base,
      v: 2,
      upcast: {
        1: (old) => Object.assign(old as object, { text: 'changed' }),
      },
    }) as AnyCommand;
    resolveUpload({ name: 'notes.add', v: 1, args }, {}, [rename]);
    expect(args.text).toBe('x');
  });

  test('the oldest versions can go', () => {
    expect(() => defineCommand({ ...base, upcast: { 2: upcast[2] } })).not.toThrow();
  });
});

test('[F0.7-AC18] every older version has an example that still works', () => {
  expect(checkOldUploads(COMMANDS, OLD_UPLOADS)).toEqual([]);
  const becomes = { id: 'n1', title: 'لبن', tags: [] };
  const first = { name: 'notes.add', v: 1, args: { id: 'n1', text: 'لبن' }, becomes };
  const second = { name: 'notes.add', v: 2, args: { id: 'n1', title: 'لبن' }, becomes };
  const check = (...uploads: OldUpload[]) => checkOldUploads([addNote], uploads);
  expect(check(first, second)).toEqual([]);
  expect(check(first)).toEqual(['notes.add: version 2 has no example in OLD_UPLOADS']);
  expect(check(first, { ...second, becomes: {} })).toEqual([
    'notes.add: the example of version 2 becomes something else',
  ]);
  expect(check(first, { ...second, args: { id: 5 } })[0]).toMatch(
    /version 2 is refused: E_INVALID/,
  );
  expect(check(first, second, { ...first, v: 0 })[0]).toMatch(/version 0 is refused: E_UNKNOWN/);
});

test.each([
  ['ios-39', true],
  ['ios-40', false],
  ['ios-100', false],
  ['android-1', false],
  ['ios-040', true],
  ['unknown', true],
])('%s is too old: %s', (build, old) => {
  expect(isTooOld(build, { ios: 40 })).toBe(old);
});

test('keeps only what the server could not understand', () => {
  expect(isKeptRejection('E_CLIENT_TOO_OLD')).toBe(true);
  expect(isKeptRejection('E_UNKNOWN_COMMAND')).toBe(true);
  expect(isKeptRejection('E_INVALID_ARGS')).toBe(true);
  expect(isKeptRejection('E_NOT_FOUND')).toBe(false);
  expect(isKeptRejection('E_DEPENDENCY_REJECTED', 'E_UNKNOWN_COMMAND')).toBe(true);
  expect(isKeptRejection('E_DEPENDENCY_REJECTED', 'E_NOT_FOUND')).toBe(false);
  expect(isKeptRejection('E_DEPENDENCY_REJECTED')).toBe(false);
});

describe('[F0.5-AC12] refused commands stay on the device', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const envelope = (id: string, client_seq: number): CommandEnvelope => ({
    id,
    name: 'notes.add',
    v: 1,
    args: { id, text: 'لبن' },
    client_seq,
    issued_at: '2026-12-01T10:00:00.000Z',
    device_id: 'd1',
    build_id: 'ios-38',
  });

  const bench = async () => {
    const kept = new Map<string, RejectedCommand>();
    const sent: CommandEnvelope[] = [];
    const rejected = {
      list: () => Promise.resolve([...kept.values()]),
      add: (command: RejectedCommand) => Promise.resolve(void kept.set(command.id, command)),
      remove: (id: string) => Promise.resolve(void kept.delete(id)),
    };
    const keep = (
      id: string,
      seq: number,
      days: number,
      buildId = 'ios-39',
      code: ErrorCode = 'E_UNKNOWN_COMMAND',
    ) =>
      keepRejected(rejected, envelope(id, seq), {
        code,
        buildId,
        now: daysAgo(days),
      });
    await keep('second', 12, 2);
    await keep('first', 3, 30);
    await keep('expired', 1, 30.1);
    let ids = 0;
    const start = (buildId: string) =>
      replayRejected({
        rejected,
        outbox: {
          nextSeq: () => Promise.resolve(100 + sent.length),
          addCommand: (command) => Promise.resolve(void sent.push(command)),
        },
        buildId,
        now,
        newId: () => `new${(ids += 1)}`,
      });
    return { keep, kept, sent, start };
  };

  test('the same build waits, and shows what it keeps', async () => {
    const { kept, sent, start } = await bench();
    expect(await start('ios-39')).toBe(0);
    expect(sent).toEqual([]);
    expect([...kept.keys()]).toEqual(['second', 'first']);
    expect(kept.get('first')).toEqual({
      ...envelope('first', 3),
      code: 'E_UNKNOWN_COMMAND',
      rejected_at: '2026-11-20T10:00:00.000Z',
      rejected_build: 'ios-39',
    });
  });

  test('the next build sends them in their order, once, as they were made', async () => {
    const { kept, sent, start } = await bench();
    expect(await start('ios-41')).toBe(2);
    expect(sent).toEqual([
      { ...envelope('first', 100), id: 'new1' },
      { ...envelope('second', 101), id: 'new2' },
    ]);
    expect(kept.size).toBe(0);
    expect(await start('ios-41')).toBe(0);
    // The server upgrades the old arguments.
    expect(sent.map(({ v, args }) => resolve(v, args).args)).toEqual([
      { id: 'first', title: 'لبن', tags: [] },
      { id: 'second', title: 'لبن', tags: [] },
    ]);
  });

  test('a command that needs a kept one waits for it and goes after it', async () => {
    const { keep, sent, start } = await bench();
    // It was still in the queue during the update, so the new build sent it and was refused.
    await keep('edit', 20, 0, 'ios-41', 'E_DEPENDENCY_REJECTED');
    expect(await start('ios-41')).toBe(3);
    expect(sent.map(({ args }) => (args as { id: string }).id)).toEqual([
      'first',
      'second',
      'edit',
    ]);
  });

  test('a command the server never ran goes again under its own id, so a lost answer does not run it twice', async () => {
    const { keep, kept, sent, start } = await bench();
    kept.clear();
    await keep('refused', 3, 1, 'ios-39', 'E_CLIENT_TOO_OLD');
    await keep('known', 4, 1, 'ios-39', 'E_INVALID_ARGS');
    expect(await start('ios-41')).toBe(2);
    expect(sent.map(({ id }) => id)).toEqual(['refused', 'new1']);
  });

  test('a command the server never ran is never dropped, however old its root', async () => {
    const { keep, kept, sent, start } = await bench();
    kept.clear();
    await keep('root', 1, 31, 'ios-39', 'E_CLIENT_TOO_OLD');
    for (let n = 0; n < 3; n += 1) await keep(`held${n}`, 2 + n, 5, 'ios-39', 'E_CLIENT_TOO_OLD');
    // The same build keeps them all.
    expect(await start('ios-39')).toBe(0);
    expect(kept.size).toBe(4);
    expect(await start('ios-41')).toBe(4);
    expect(sent.map(({ id }) => id)).toEqual(['root', 'held0', 'held1', 'held2']);
    expect(kept.size).toBe(0);
  });

  test('a dependent command alone does not go in circles', async () => {
    const { keep, start } = await bench();
    expect(await start('ios-41')).toBe(2);
    await keep('root', 20, 0, 'ios-41');
    await keep('edit', 21, 0, 'ios-41', 'E_DEPENDENCY_REJECTED');
    expect(await start('ios-41')).toBe(0);
    expect(await start('ios-42')).toBe(2);
  });
});
