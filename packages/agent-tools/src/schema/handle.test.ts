// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { HANDLE, HANDLE_KINDS, type HandleKind, handleOf } from './handle.js';

const kinds = Object.keys(HANDLE_KINDS) as HandleKind[];

describe('[F3.2] handle-typed arguments (Behavior 3a)', () => {
  test('every kind has its own letter, and its handles are handles', () => {
    const letters = Object.values(HANDLE_KINDS);
    expect(new Set(letters).size).toBe(letters.length);
    for (const letter of letters) expect(HANDLE.test(`${letter}12`)).toBe(true);
  });

  test.each(kinds)('handleOf(%s) accepts its own handles only', (kind) => {
    const letter = HANDLE_KINDS[kind];
    const other = kinds.map((k) => HANDLE_KINDS[k]).find((l) => l !== letter) ?? 'X';
    const type = handleOf(kind);
    expect(type.safeParse(`${letter}1`).success).toBe(true);
    expect(type.safeParse(`${letter}999999`).success).toBe(true);
    for (const wrong of [
      `${other}1`,
      `${letter}1234567`,
      `${letter}`,
      `${letter.toLowerCase()}1`,
      '0192b0f4-6a4e-7c1d-9b0e-3f2a1c4d5e6f',
      'اجتماع المورد',
    ]) {
      expect(type.safeParse(wrong).success).toBe(false);
    }
  });

  test('the JSON schema of a handle is a pattern and a description, with no UUID format', () => {
    expect(z.toJSONSchema(handleOf('item'))).toMatchObject({
      type: 'string',
      pattern: '^I\\d{1,6}$',
      description: 'item handle from an earlier result, like I12',
    });
    expect(z.toJSONSchema(handleOf('plan_entry'))).toMatchObject({
      description: 'plan entry handle from an earlier result, like L12',
    });
  });
});
