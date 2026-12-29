// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { duplicateWebhook, WEBHOOKS } from './scenarios/duplicate-webhook.ts';
import { SCENARIOS, select } from './run.ts';

describe('the chaos suite (T0.6-14)', () => {
  test('has every scenario of its task row', () => {
    expect(SCENARIOS.map(({ name }) => name)).toEqual([
      'postgres-restart',
      'worker-crash',
      'objectstore-outage',
      'network-flapping',
      'duplicate-webhook',
      'archive-outage',
    ]);
    expect(new Set(SCENARIOS.map(({ name }) => name)).size).toBe(SCENARIOS.length);
    for (const { covers } of SCENARIOS) expect(covers).toContain('T0.6-14');
  });

  test('picks scenarios by name, all of them by default', () => {
    expect(select(SCENARIOS, [])).toHaveLength(SCENARIOS.length);
    expect(select(SCENARIOS, ['archive-outage', 'worker-crash']).map(({ name }) => name)).toEqual([
      'worker-crash',
      'archive-outage',
    ]);
  });

  test('an unknown name is an error, not an empty run', () => {
    expect(() => select(SCENARIOS, ['postgres-restrat'])).toThrow(
      /Unknown scenario postgres-restrat; there are/,
    );
  });

  test('the duplicate webhook stays pending until the first webhook route joins', () => {
    expect(WEBHOOKS).toEqual([]);
    expect(duplicateWebhook.pending).toMatch(/T4\.6-07/);
  });
});
