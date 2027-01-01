// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { nudgeKindSchema } from '../enums.js';
import { deterministicId } from '../ids.js';
import { NOTIFICATION_KIND_PATTERN } from '../reminders.js';
import { nudgeDedupeKey, nudgeRuleId } from './nudges.js';

const TENANT = '00000000-0000-4000-8000-000000000001';
const USER = '00000000-0000-4000-8000-000000000002';

describe('nudge kinds', () => {
  test('are the complete list of 02 §2.8', () => {
    expect(nudgeKindSchema.options).toHaveLength(18);
    expect(nudgeKindSchema.options).toContain('deadline_risk');
    expect(nudgeKindSchema.options).toContain('review_inbox');
  });

  test.each(nudgeKindSchema.options)('%s is also a notification kind', (kind) => {
    expect(kind).toMatch(new RegExp(NOTIFICATION_KIND_PATTERN));
  });
});

describe('nudgeRuleId', () => {
  test('is the UUIDv5 of tenant, user and kind, so devices and the server agree', () => {
    const id = nudgeRuleId(TENANT, USER, 'deadline_risk');
    expect(id).toBe(deterministicId(TENANT, 'nudge_rules', USER, 'deadline_risk'));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('differs per kind and per user', () => {
    const ids = new Set([
      nudgeRuleId(TENANT, USER, 'deadline_risk'),
      nudgeRuleId(TENANT, USER, 'review_inbox'),
      nudgeRuleId(TENANT, TENANT, 'deadline_risk'),
    ]);
    expect(ids.size).toBe(3);
  });
});

describe('nudgeDedupeKey', () => {
  test('namespaces the key by kind', () => {
    expect(nudgeDedupeKey('deadline_risk', 'item:abc:2027-01-02')).toBe(
      'nudge:deadline_risk:item:abc:2027-01-02',
    );
    expect(nudgeDedupeKey('review_inbox', 'x')).not.toBe(nudgeDedupeKey('deadline_risk', 'x'));
  });

  test.each(['', 'has space', 'x'.repeat(201), 'ن'])('refuses %j', (key) => {
    expect(() => nudgeDedupeKey('deadline_risk', key)).toThrow(TypeError);
  });
});
