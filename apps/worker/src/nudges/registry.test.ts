// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { NUDGE_TRIGGERS, TriggerRegistry } from './registry.js';
import { candidateSchema, DEFAULT_COOLDOWN_H, type NudgeTrigger } from './trigger.js';

const trigger = (overrides: Partial<NudgeTrigger> = {}): NudgeTrigger => ({
  kind: 'deadline_risk',
  schedule: { kind: 'interval', minutes: 60 },
  evaluate: () => Promise.resolve([]),
  ...overrides,
});

describe('TriggerRegistry', () => {
  test('finds a trigger by its kind', () => {
    const risk = trigger();
    const inbox = trigger({ kind: 'review_inbox', schedule: { kind: 'daily', at: '10:00' } });
    const registry = new TriggerRegistry([risk, inbox]);
    expect(registry.get('deadline_risk')).toBe(risk);
    expect(registry.get('review_inbox')).toBe(inbox);
    expect(registry.kinds()).toEqual(['deadline_risk', 'review_inbox']);
  });

  test('has no trigger for a kind nobody registered, or a kind that does not exist', () => {
    const registry = new TriggerRegistry([trigger()]);
    expect(registry.get('day_close')).toBeUndefined();
    expect(registry.get('not_a_kind')).toBeUndefined();
  });

  test('refuses a second trigger of the same kind', () => {
    expect(() => new TriggerRegistry([trigger(), trigger()])).toThrow(
      'Two triggers for the nudge kind deadline_risk',
    );
  });

  test('refuses a kind that is not one of nudge_rules', () => {
    expect(() => new TriggerRegistry([trigger({ kind: 'lunch' as never })])).toThrow(TypeError);
  });

  test.each([
    { kind: 'interval', minutes: 0 },
    { kind: 'interval', minutes: 1.5 },
    { kind: 'interval', minutes: 1441 },
    { kind: 'daily', at: '24:00' },
    { kind: 'daily', at: '9:00' },
    { kind: 'weekly' },
  ])('refuses the schedule %j', (schedule) => {
    expect(() => new TriggerRegistry([trigger({ schedule: schedule as never })])).toThrow(
      'is not valid',
    );
  });

  test.each([-1, 1.5])('refuses a grace of %d minutes', (graceMinutes) => {
    expect(() => new TriggerRegistry([trigger({ graceMinutes })])).toThrow(TypeError);
  });

  test('the running worker registers no trigger yet: the kinds come with their features', () => {
    expect(NUDGE_TRIGGERS).toEqual([]);
    expect(new TriggerRegistry().kinds()).toEqual([]);
  });
});

describe('candidates', () => {
  const subject = { type: 'item', id: '00000000-0000-4000-8000-000000000001' };

  test('get the default cooldown of 72 hours and no data', () => {
    expect(candidateSchema.parse({ subject, score: 0.5, dedupe_key: 'item:1' })).toEqual({
      subject,
      score: 0.5,
      dedupe_key: 'item:1',
      cooldown_h: DEFAULT_COOLDOWN_H,
      data: {},
    });
    expect(DEFAULT_COOLDOWN_H).toBe(72);
  });

  test.each([
    { score: -0.1 },
    { score: 1.1 },
    { dedupe_key: '' },
    { dedupe_key: 'two words' },
    { cooldown_h: -1 },
    { cooldown_h: 721 },
    { subject: { type: 'Item', id: subject.id } },
    { subject: { type: 'item', id: 'x' } },
  ])('refuses %j', (change) => {
    const candidate = { subject, score: 0.5, dedupe_key: 'item:1', ...change };
    expect(candidateSchema.safeParse(candidate).success).toBe(false);
  });
});
