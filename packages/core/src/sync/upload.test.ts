// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { CommandError } from '../commands/errors.js';
import type { Json } from '../commands/repo.js';
import {
  idsIn,
  isTooDeep,
  MAX_ARGS_DEPTH,
  remapIds,
  UPLOAD_BATCH_MAX,
  uploadRequestSchema,
} from './upload.js';

const A = '01900000-0000-7000-8000-00000000000a';
const B = '01900000-0000-7000-8000-00000000000b';
const C = '01900000-0000-7000-8000-00000000000c';

const command = (client_seq: number) => ({
  id: A,
  name: 'settings.update',
  v: 1,
  args: { group: 'general' },
  client_seq,
  issued_at: '2026-12-23T10:00:00+02:00',
  device_id: B,
  build_id: 'ios-42',
});

test('an upload has the commands of a device in their order', () => {
  const parsed = uploadRequestSchema.parse({
    sent_at: '2026-12-23T08:00:01Z',
    commands: [command(1), command(2)],
  });
  expect(parsed.sent_at).toBe('2026-12-23T08:00:01.000Z');
  expect(parsed.commands[0]?.issued_at).toBe('2026-12-23T08:00:00.000Z');
  const accepted = (commands: unknown[]) =>
    uploadRequestSchema.safeParse({ sent_at: '2026-12-23T08:00:01Z', commands }).success;
  expect(accepted([command(2), command(1)])).toBe(false);
  expect(accepted([command(1), command(1)])).toBe(false);
  expect(accepted([])).toBe(false);
  expect(accepted(Array.from({ length: UPLOAD_BATCH_MAX + 1 }, (_, i) => command(i)))).toBe(false);
  expect(accepted([{ ...command(1), build_id: 'nokia-1' }])).toBe(false);
  expect(accepted([{ ...command(1), extra: true }])).toBe(false);
  const { args: _, ...withoutArgs } = command(1);
  expect(accepted([withoutArgs])).toBe(false);
  expect(accepted([{ ...command(1), args: null }])).toBe(true);
});

test('idsIn finds every id once, at any depth, and nothing else', () => {
  expect(
    idsIn({ id: A, nested: { list: [B, A.toUpperCase(), 'not-an-id', 3, null, true] }, [C]: 'x' }),
  ).toEqual([A, B]);
  expect(idsIn(null)).toEqual([]);
});

test('remapIds replaces ids in values, not in keys', () => {
  const remap = { [A]: C };
  expect(
    remapIds({ id: A.toUpperCase(), tags: [A, B], [A]: A, n: 1, f: false, z: null }, remap),
  ).toEqual({
    id: C,
    tags: [C, B],
    [A]: C,
    n: 1,
    f: false,
    z: null,
  });
  expect(remapIds('plain', remap)).toBe('plain');
});

/** `depth` levels of arrays around `inner`, built without recursion like a parser would. */
function nested(depth: number, inner: Json = A): Json {
  let value = inner;
  for (let level = 0; level < depth; level += 1) value = [value];
  return value;
}

test('arguments may nest MAX_ARGS_DEPTH levels deep, and no deeper', () => {
  expect(isTooDeep(nested(MAX_ARGS_DEPTH))).toBe(false);
  expect(isTooDeep(nested(MAX_ARGS_DEPTH + 1))).toBe(true);
  expect(isTooDeep({ a: { b: nested(MAX_ARGS_DEPTH - 2) } })).toBe(false);
  expect(isTooDeep({ a: { b: nested(MAX_ARGS_DEPTH - 1) } })).toBe(true);
  expect(isTooDeep('plain')).toBe(false);
  expect(remapIds(nested(MAX_ARGS_DEPTH), { [A]: C })).toEqual(nested(MAX_ARGS_DEPTH, C));
});

// A body of 600 kB, under the limit of the API, used to throw a RangeError outside the savepoint of its command, so the
// whole upload failed and the device sent it again forever (T0.5-09).
test('arguments nested far deeper than any schema are refused, never a stack overflow', () => {
  const hostile = nested(300_000);
  expect(isTooDeep(hostile)).toBe(true);
  expect(() => remapIds(hostile, {})).toThrow(new CommandError('E_INVALID_ARGS'));
  // Only what a command could accept is looked at.
  expect(idsIn({ id: B, deep: hostile })).toEqual([B]);
});

// Regressions of T0.5-09: both passed the schema and failed the whole upload when the refusal was stored.
test.each([
  ['a version beyond a Postgres integer', { v: 2_147_483_648 }],
  ['a NUL in the name', { name: 'x\u0000y' }],
])('an upload with %s is malformed', (_, change) => {
  const upload = { sent_at: '2026-12-23T10:30:00Z', commands: [{ ...command(1), ...change }] };
  expect(uploadRequestSchema.safeParse(upload).success).toBe(false);
  expect(
    uploadRequestSchema.safeParse({ ...upload, commands: [{ ...command(1), v: 2_147_483_647 }] })
      .success,
  ).toBe(true);
});
