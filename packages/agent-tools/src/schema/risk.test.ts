// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { BULK_THRESHOLD, bulkAbove, isRisk, maxRisk, RISKS, TIER_OF_RISK } from './risk.js';

describe('[F3.2] risk levels (02 §5.3, 03-ai §7.1)', () => {
  test('the levels go from read to external, and map one to one to T0–T3', () => {
    expect(RISKS).toEqual(['read', 'write', 'bulk', 'external']);
    expect(RISKS.map((risk) => TIER_OF_RISK[risk])).toEqual(['T0', 'T1', 'T2', 'T3']);
  });

  test('there is no T4 level: a forbidden operation is never a tool', () => {
    expect(Object.values(TIER_OF_RISK)).not.toContain('T4');
  });

  test('the bulk threshold is 5', () => {
    expect(BULK_THRESHOLD).toBe(5);
  });

  test.each([
    [['read', 'write'], 'write'],
    [['external', 'bulk'], 'external'],
    [['write', 'read', 'bulk'], 'bulk'],
    [['read'], 'read'],
  ] as const)('maxRisk of %j is %s', ([first, ...rest], expected) => {
    expect(maxRisk(first, ...rest)).toBe(expected);
  });

  test('bulkAbove turns more than 5 items into bulk and never lowers the base', () => {
    expect(bulkAbove(5)).toBe('write');
    expect(bulkAbove(6)).toBe('bulk');
    expect(bulkAbove(6, 'external')).toBe('external');
    expect(bulkAbove(1, 'external')).toBe('external');
  });

  test('isRisk accepts only the four levels', () => {
    expect(RISKS.every(isRisk)).toBe(true);
    expect(['T1', 'forbidden', '', null, 1].some(isRisk)).toBe(false);
  });
});
