// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { countUnions, MAX_UNIONS, strictSchema } from '../client/schema.js';
import { routeResultSchema } from './route.js';

describe('routeResultSchema', () => {
  test('passes the strict-mode rules of every provider in the chain', () => {
    const json = strictSchema(routeResultSchema);
    expect(countUnions(json)).toBeLessThanOrEqual(MAX_UNIONS);
    expect(json).toMatchObject({
      required: ['workspace', 'project', 'confidence', 'reason'],
      additionalProperties: false,
    });
  });

  test('accepts handles only', () => {
    const answer = { workspace: 'W1', project: 'J12', confidence: 0.9, reason: 'المطعم' };
    expect(routeResultSchema.safeParse(answer).success).toBe(true);
    for (const wrong of [
      { workspace: 'J1' },
      { workspace: '0b9e6f1c-7a52-4c55-9c39-4f0a0c4b8d11' },
      { project: 'W2' },
      { confidence: 1.2 },
      { reason: 'x'.repeat(121) },
    ]) {
      expect(routeResultSchema.safeParse({ ...answer, ...wrong }).success).toBe(false);
    }
  });
});
