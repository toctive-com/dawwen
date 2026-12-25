// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { acceptsUnions, countUnions, MAX_UNIONS, strictSchema } from './schema.js';

/** The schema of one field. */
const field = (type: z.ZodType) =>
  (strictSchema(z.object({ x: type })) as { properties: { x: object } }).properties.x;

describe('a schema for every provider', () => {
  test.each<[string, z.ZodType, object]>([
    // zod gives every integer the limits of safe integers, which Anthropic rejects.
    ['an integer', z.int(), { type: 'integer' }],
    [
      'a number with limits',
      z.int().min(1).max(4).describe('Priority'),
      { type: 'integer', description: 'Priority (at least 1, at most 4)' },
    ],
    [
      'a number between two others',
      z.number().gt(0).lt(1).multipleOf(0.1),
      { type: 'number', description: '(more than 0, less than 1, a multiple of 0.1)' },
    ],
    [
      'a text with limits',
      z.string().min(2).max(140),
      { type: 'string', description: '(length at least 2, length at most 140)' },
    ],
    [
      'a list with limits',
      z.array(z.string()).min(2).max(3),
      {
        type: 'array',
        items: { type: 'string' },
        description: '(length at least 2, length at most 3)',
      },
    ],
    [
      'a list that is not empty',
      z.array(z.string()).min(1),
      { type: 'array', items: { type: 'string' }, minItems: 1 },
    ],
    ['a date', z.iso.date(), { type: 'string', format: 'date' }],
    [
      'a date and time with an offset',
      z.iso.datetime({ offset: true }),
      { type: 'string', format: 'date-time' },
    ],
    [
      'a link, a format that OpenAI lacks',
      z.url(),
      { type: 'string', description: '(format: uri)' },
    ],
    ['a start', z.string().startsWith('W'), { type: 'string', pattern: '^W.*' }],
    ['a group', z.string().regex(/^(?:a|b)$/), { type: 'string', pattern: '^(a|b)$' }],
    [
      'an empty value with limits',
      z.int().max(4).nullable(),
      { anyOf: [{ type: 'integer', description: '(at most 4)' }, { type: 'null' }] },
    ],
    [
      'an empty object',
      z.object({}),
      { type: 'object', properties: {}, required: [], additionalProperties: false },
    ],
    ['a pattern', z.string().regex(/^[WJ]\d{1,3}$/), { type: 'string', pattern: '^[WJ]\\d{1,3}$' }],
    ['a constant', z.literal(2), { type: 'number', enum: [2] }],
    [
      'a choice of objects',
      z.discriminatedUnion('k', [
        z.object({ k: z.literal('a') }),
        z.object({ k: z.literal('b'), n: z.int() }),
      ]),
      {
        anyOf: [
          {
            type: 'object',
            properties: { k: { type: 'string', enum: ['a'] } },
            required: ['k'],
            additionalProperties: false,
          },
          {
            type: 'object',
            properties: { k: { type: 'string', enum: ['b'] }, n: { type: 'integer' } },
            required: ['k', 'n'],
            additionalProperties: false,
          },
        ],
      },
    ],
  ])('%s', (_, type, expected) => {
    expect(field(type)).toEqual(expected);
  });

  const node = z.object({
    get children() {
      return z.array(node);
    },
  });
  const nested = (levels: number): z.ZodType =>
    levels === 0 ? z.string() : z.object({ a: nested(levels - 1) });

  test.each<[string, z.ZodType, string]>([
    ['an optional field', z.object({ a: z.string().optional() }), 'x: use nullable()'],
    ['an optional field in a list', z.array(z.object({ a: z.int().optional() })), 'x[]: use null'],
    ['a record', z.record(z.string(), z.string()), 'instead of a record'],
    ['a tuple', z.tuple([z.string(), z.int()]), 'instead of a tuple'],
    ['a schema in itself', node, 'contain itself'],
    ['a pattern that looks ahead', z.string().regex(/^(?=a)/), 'look around'],
    ['a value without a type', z.unknown(), 'has no type'],
    ['an unknown keyword', z.string().meta({ contentEncoding: 'base64' }), 'contentEncoding'],
    [
      'too many values',
      z.enum(Array.from({ length: 1001 }, (_, i) => String(i))),
      'more than 1000',
    ],
    ['deep nesting', nested(5), 'deeper than 5'],
    // OpenAI answers with an offset, which this zod schema rejects.
    ['a date and time only in UTC', z.iso.datetime(), 'offset: true'],
  ])('refuses %s', (_, type, message) => {
    expect(() => field(type)).toThrow(message);
  });

  test('refuses a root that is not an object', () => {
    expect(() => strictSchema(z.array(z.string()))).toThrow('root must be an object');
  });

  test('allows five levels', () => {
    expect(() => field(nested(4))).not.toThrow();
  });
});

test('counts the fields with more than one type, also in lists', () => {
  const schema = z.object({
    // The name of a field is not a keyword.
    type: z.string().nullable(),
    list: z.array(z.object({ a: z.int().nullable(), b: z.union([z.string(), z.number()]) })),
    c: z.string(),
  });
  expect(countUnions(strictSchema(schema))).toBe(3);
  expect(countUnions(undefined)).toBe(0);
});

test('only the models of Anthropic limit them', () => {
  expect(acceptsUnions('anthropic/claude-haiku-5.5', MAX_UNIONS)).toBe(true);
  expect(acceptsUnions('anthropic/claude-haiku-5.5', MAX_UNIONS + 1)).toBe(false);
  expect(acceptsUnions('openai/gpt-6-luna', MAX_UNIONS + 1)).toBe(true);
});
