// SPDX-License-Identifier: AGPL-3.0-only
import { toWire, type WhenSpec } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { countUnions, MAX_UNIONS, strictSchema } from '../client/schema.js';
import { searchRewriteSchema } from './search.js';

const lastMonth: WhenSpec = {
  v: 1,
  raw: 'الشهر اللي فات',
  role: 'start',
  relation: 'on',
  anchor: 'month',
  weekday: null,
  qualifier: 'last',
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
};

const answer = {
  queries: ['وعدت حسن', 'وعد حسن'],
  people: ['P1'],
  workspaces: ['W2'],
  when: [toWire(lastMonth)],
  direction: 'past',
};

describe('searchRewriteSchema', () => {
  test('passes the strict-mode rules of every provider in the chain, with no union', () => {
    const json = strictSchema(searchRewriteSchema);
    expect(countUnions(json)).toBe(0);
    expect(countUnions(json)).toBeLessThanOrEqual(MAX_UNIONS);
    expect(json).toMatchObject({
      required: ['queries', 'people', 'workspaces', 'when', 'direction'],
      additionalProperties: false,
    });
  });

  test('accepts handles, at most one time phrase and no time phrase', () => {
    expect(searchRewriteSchema.safeParse(answer).success).toBe(true);
    expect(searchRewriteSchema.safeParse({ ...answer, when: [], people: [] }).success).toBe(true);
  });

  test('refuses ids, a fourth query, an empty query, and two time phrases', () => {
    for (const wrong of [
      { people: ['0b9e6f1c-7a52-4c55-9c39-4f0a0c4b8d11'] },
      { people: ['W1'] },
      { workspaces: ['P1'] },
      { queries: [] },
      { queries: ['a', 'b', 'c', 'd'] },
      { queries: [''] },
      { queries: ['x'.repeat(201)] },
      { when: [toWire(lastMonth), toWire(lastMonth)] },
      { direction: 'later' },
      { people: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'] },
    ]) {
      expect(
        searchRewriteSchema.safeParse({ ...answer, ...wrong }).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });
});
