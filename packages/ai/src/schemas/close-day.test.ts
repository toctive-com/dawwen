// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, strictSchema } from '../client/schema.js';
import {
  CLOSE_DAY_MAX_EXTRA_MOVES,
  CLOSE_DAY_MAX_INSIGHTS,
  CLOSE_DAY_MAX_MOVES,
  type CloseDayResult,
  closeDayResultSchema,
  NO_WHEN,
} from './close-day.js';

const wire = {
  ...NO_WHEN,
  raw: 'الحد',
  anchor: 'weekday',
  weekday: 'sun',
  qualifier: 'plain',
} as const;

const answer: CloseDayResult = {
  summary: 'التقرير خلص والباقي على الحد',
  moves: [
    { entry: 'L1', action: 'done', when: NO_WHEN, person_mention: '' },
    { entry: 'L2', action: 'move', when: wire, person_mention: '' },
    { entry: 'L3', action: 'delegate', when: NO_WHEN, person_mention: 'حسن' },
  ],
  extra_moves: [{ item: 'I1', action: 'done', when: NO_WHEN, person_mention: '' }],
  insights: ['أغلب المتأجل النهارده كان مكالمات'],
  understood: 'all',
};
const move = (fields: object) => ({ ...answer, moves: [{ ...answer.moves[0], ...fields }] });

describe('closeDayResultSchema', () => {
  test('is strict-mode valid with no union at all, WhenSpecWire included', () => {
    const json = strictSchema(closeDayResultSchema);
    expect(countUnions(json)).toBe(0);
    expect(json).toMatchObject({
      required: ['summary', 'moves', 'extra_moves', 'insights', 'understood'],
      additionalProperties: false,
    });
  });

  test('accepts an answer with handles, a wire time phrase and a person mention', () => {
    expect(closeDayResultSchema.safeParse(answer).success).toBe(true);
  });

  test('[F5.3] plan entries are L<n> handles and open items I<n>: never an id or another kind', () => {
    for (const entry of ['L0', 'L999']) {
      expect(closeDayResultSchema.safeParse(move({ entry })).success, entry).toBe(true);
    }
    for (const entry of [
      'I1',
      'W1',
      'L',
      'L1000',
      'l1',
      ' L1',
      'L1 ',
      '0b9e6f1c-7a52-4c55-9c39-4f0a0c4b8d11',
    ]) {
      expect(closeDayResultSchema.safeParse(move({ entry })).success, entry).toBe(false);
    }
    const extra = (item: string) => ({
      ...answer,
      extra_moves: [{ ...answer.extra_moves[0], item }],
    });
    expect(closeDayResultSchema.safeParse(extra('I12')).success).toBe(true);
    expect(closeDayResultSchema.safeParse(extra('L12')).success).toBe(false);
  });

  test('refuses a null or listed when, an unknown anchor, an unknown action and a null mention', () => {
    for (const wrong of [
      { when: null },
      { when: [wire] },
      { when: { ...wire, anchor: 'marsday' } },
      { action: 'postpone' },
      { person_mention: null },
      { person_mention: 'x'.repeat(61) },
    ]) {
      expect(closeDayResultSchema.safeParse(move(wrong)).success, JSON.stringify(wrong)).toBe(
        false,
      );
    }
  });

  test('caps the lists and the texts', () => {
    const many = <T>(value: T, count: number) => Array.from({ length: count }, () => value);
    for (const wrong of [
      { moves: many(answer.moves[0], CLOSE_DAY_MAX_MOVES + 1) },
      { extra_moves: many(answer.extra_moves[0], CLOSE_DAY_MAX_EXTRA_MOVES + 1) },
      { insights: many('x', CLOSE_DAY_MAX_INSIGHTS + 1) },
      { insights: [''] },
      { insights: ['x'.repeat(121)] },
      { summary: 'x'.repeat(201) },
      { understood: 'maybe' },
    ]) {
      expect(closeDayResultSchema.safeParse({ ...answer, ...wrong }).success).toBe(false);
    }
  });
});
