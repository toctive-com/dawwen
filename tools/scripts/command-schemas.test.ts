// SPDX-License-Identifier: AGPL-3.0-only
import { type AnyCommand, COMMANDS, defineCommand, type Json } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { compareCommands, describeCommands } from './command-schemas.js';

const command = (args: z.ZodType, more: object = {}) =>
  defineCommand({
    name: 'notes.add',
    v: 1,
    clientCallable: true,
    args,
    touches: {},
    run: () => Promise.resolve(),
    ...more,
  }) as AnyCommand;
const compare = (before: AnyCommand[], after: AnyCommand[]) =>
  compareCommands(describeCommands(before), describeCommands(after));
const compareArgs = (before: z.ZodType, after: z.ZodType) =>
  compare([command(before)], [command(after)]);

const text = z.string();
const object = (shape: z.ZodRawShape) => z.strictObject(shape);
const choice = (...groups: [string, z.ZodType][]) =>
  z.union(groups.map(([group, patch]) => object({ group: z.literal(group), patch })));

describe('[F0.7-AC18] what older apps send is still accepted', () => {
  test.each<[string, z.ZodType, z.ZodType]>([
    ['an optional field', object({ a: text }), object({ a: text, b: text.optional() })],
    ['a field that may be missing', object({ a: text }), object({ a: text.optional() })],
    ['a field that may be empty', object({ a: text }), object({ a: text.nullable() })],
    ['one more value', z.enum(['a', 'b']), z.enum(['c', 'b', 'a'])],
    ['any text for a list of values', z.enum(['a', 'b']), text],
    ['several values for one', z.literal('a'), z.enum(['a', 'b'])],
    ['a longer text', text.min(2).max(5), text.min(1).max(9)],
    ['fractions', z.int(), z.number()],
    ['one more choice', choice(['a', text]), choice(['b', text], ['a', text])],
    ['a list with more', z.array(z.enum(['a'])), z.array(z.enum(['a', 'b'])).optional()],
    [
      'one more name',
      z.partialRecord(z.enum(['a']), text),
      z.partialRecord(z.enum(['a', 'b']), text),
    ],
    ['another description', text, text.describe('new')],
    ['anything', object({ a: text }), object({ a: z.unknown() })],
  ])('%s', (_, before, after) => {
    expect(compareArgs(before, before)).toEqual([]);
    expect(compareArgs(object({ x: before }), object({ x: after }))).toEqual([]);
  });

  test.each<[string, z.ZodType, z.ZodType, string]>([
    ['a removed field', object({ a: text, b: text }), object({ a: text }), '.b: was removed'],
    ['a renamed field', object({ a: text }), object({ b: text }), '.b: is required now'],
    ['a new required field', object({}), object({ a: text }), '.a: is required now'],
    [
      'a field that was optional',
      object({ a: text.optional() }),
      object({ a: text }),
      '.a: is req',
    ],
    ['a field that may not be empty', object({ a: text.nullable() }), object({ a: text }), '.a: '],
    ['one value less', z.enum(['a', 'b']), z.enum(['a']), '["b"] is not accepted'],
    ['a list of values for text', text, z.enum(['a']), 'accepts only ["a"] now'],
    ['a shorter text', text.max(9), text.max(5), 'maxLength was 9, is 5'],
    ['a limit', text, text.max(5), 'maxLength was anything, is 5'],
    ['a form', text, text.regex(/a/), 'pattern was anything'],
    ['another type', text, z.int(), 'was "string", is "integer"'],
    ['only whole numbers', z.number(), z.int(), 'was "number", is "integer"'],
    [
      'one choice less',
      choice(['a', text], ['b', text]),
      choice(['a', text]),
      '.group: ["b"] is not accepted',
    ],
    [
      'a narrower choice',
      choice(['a', text], ['b', text]),
      choice(['a', text], ['b', z.int()]),
      '.patch: was "string"',
    ],
    ['a list with less', z.array(z.enum(['a', 'b'])), z.array(z.enum(['a'])), '[]: ["b"]'],
    ['a stricter object', z.object({}), object({}), 'additionalProperties|was removed'],
    ['a type for anything', z.json(), text, 'not accepted|was '],
  ])('not %s', (_, before, after, problem) => {
    const problems = compareArgs(object({ x: before }), object({ x: after }));
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join()).toMatch(/^notes\.add\.x/);
    expect(
      problem.split('|').some((one) => problems.join().includes(one)),
      problems.join(),
    ).toBe(true);
  });

  const upcast = { 1: (args: Json) => args };
  const [old, next] = [object({ a: text }), object({ b: text })];
  test('a new version needs the way from the old one', () => {
    expect(compare([command(old)], [command(next, { v: 2, upcast })])).toEqual([]);
    expect(compare([command(old)], [command(next, { v: 2 })])).toEqual([
      'notes.add: version 1 is not accepted any more',
    ]);
    const second = command(next, { v: 2, upcast });
    expect(compare([second], [command(next, { v: 2 })])).toEqual([
      'notes.add: version 1 is not accepted any more',
    ]);
    expect(compare([second], [command(old)])).toEqual([
      'notes.add: version 2 is not accepted any more',
    ]);
  });

  test('a command stays, under its name, and offline', () => {
    const gone = ['notes.add: was removed or renamed, or is online-only now'];
    expect(compare([command(old)], [])).toEqual(gone);
    expect(compare([command(old)], [command(old, { name: 'notes.create' })])).toEqual(gone);
    expect(compare([command(old)], [command(old, { clientCallable: false })])).toEqual(gone);
    expect(compare([], [command(old)])).toEqual([]);
  });

  test('the real commands', () => {
    expect(compare([...COMMANDS], [...COMMANDS])).toEqual([]);
    const written = JSON.stringify(describeCommands(COMMANDS)).replace('"latn"', '"other"');
    expect(compareCommands(describeCommands(COMMANDS), JSON.parse(written) as never)).toEqual([
      'settings.update.patch.numerals: ["latn"] is not accepted',
    ]);
  });
});
