// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryAlertPushes, noAlertPushes, planDelivery } from './delivery.js';

const limits = { emailPerHour: 5, pushPerHour: 2 };
const ready = { hasRecipient: true, pushAvailable: true };

describe('[F0.8-AC9] owner delivery', () => {
  test('an email per alert and one push for the run, pending until they go out', () => {
    expect(planDelivery(3, limits, { emails: 0, pushes: 0 }, ready)).toEqual({
      email: ['pending', 'pending', 'pending'],
      push: ['pending', 'collapsed', 'collapsed'],
      single: [0, 1, 2],
      summary: [],
      pushOnce: true,
    });
  });

  test('at the email limit, the last allowed email lists the rest', () => {
    const plan = planDelivery(4, limits, { emails: 3, pushes: 0 }, ready);
    expect(plan.single).toEqual([0]);
    expect(plan.summary).toEqual([1, 2, 3]);
    expect(plan.email).toEqual(['pending', 'pending', 'collapsed', 'collapsed']);
  });

  test('with one email left, it lists all', () => {
    const plan = planDelivery(2, limits, { emails: 4, pushes: 0 }, ready);
    expect(plan).toMatchObject({ single: [], summary: [0, 1], email: ['pending', 'collapsed'] });
  });

  test('past the limits nothing more goes out', () => {
    expect(planDelivery(2, limits, { emails: 5, pushes: 2 }, ready)).toEqual({
      email: ['rate_limited', 'rate_limited'],
      push: ['rate_limited', 'rate_limited'],
      single: [],
      summary: [],
      pushOnce: false,
    });
  });

  test('says when there is nobody to tell and no push channel', () => {
    expect(
      planDelivery(
        1,
        limits,
        { emails: 0, pushes: 0 },
        { hasRecipient: false, pushAvailable: false },
      ),
    ).toEqual({
      email: ['no_recipient'],
      push: ['unavailable'],
      single: [],
      summary: [],
      pushOnce: false,
    });
  });

  test('plans nothing for no alerts', () => {
    expect(planDelivery(0, limits, { emails: 0, pushes: 0 }, ready).pushOnce).toBe(false);
  });
});

test('push channels', async () => {
  const push = { tenantId: 't', to: 'operator' as const, alerts: [] };
  expect(noAlertPushes.available).toBe(false);
  await expect(noAlertPushes.send(push)).resolves.toBe(false);
  const memory = createMemoryAlertPushes();
  await expect(memory.send(push)).resolves.toBe(true);
  expect(memory.sent).toEqual([push]);
});
