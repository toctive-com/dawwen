// SPDX-License-Identifier: AGPL-3.0-only
// The comparison with OpenRouter's activity, with the recorded answers of fixtures/openrouter-activity.json and no
// network (F0.8-AC3, T0.8-08).
import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import {
  ActivityError,
  type ActivityRow,
  compareDay,
  completedUtcDays,
  createOpenRouterActivity,
  DRIFT_FLOOR_USD,
  DRIFT_RATIO,
  utcDayBounds,
} from './activity.js';
import { cairoDayBounds, recentCairoDays } from './rollup.js';

interface Case {
  id: string;
  date: string;
  status: number;
  body: unknown;
}
const recording = JSON.parse(
  readFileSync(new URL('fixtures/openrouter-activity.json', import.meta.url), 'utf8'),
) as { synthetic: boolean; source: string; cases: Case[] };
const caseOf = (id: string) => {
  const found = recording.cases.find((entry) => entry.id === id);
  if (!found) throw new Error(`No case ${id}`);
  return found;
};
const rowsOf = (id: string) => (caseOf(id).body as { data: ActivityRow[] }).data;

/** A fetch that answers with the recorded case and remembers what was asked. */
function recorded(id: string) {
  const { status, body } = caseOf(id);
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

const KEY_HASH = 'a'.repeat(64);
const GEMINI = 'google/gemini-3.5-flash';
const GEMINI_DATED = 'google/gemini-3.5-flash-20261104';
const MINI = 'openai/gpt-5.5-mini';

test('the fixture says it is hand-authored', () => {
  expect(recording.synthetic).toBe(true);
  expect(recording.source).toMatch(/without a live call/);
});

describe('the OpenRouter activity client', () => {
  test('asks for one UTC day of one key with the management key, and reads every line', async () => {
    const fetch = recorded('matches-two-models');
    const activity = createOpenRouterActivity({ managementKey: 'mgmt-test', fetch });
    const rows = await activity.read('2026-12-28', KEY_HASH);
    expect(rows).toHaveLength(3);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(
      `https://openrouter.ai/api/v1/activity?date=2026-12-28&api_key_hash=${KEY_HASH}`,
    );
    expect(init?.headers).toEqual({ Authorization: 'Bearer mgmt-test' });
  });

  test('drops lines of another day', async () => {
    const activity = createOpenRouterActivity({
      managementKey: 'mgmt-test',
      fetch: recorded('matches-two-models'),
    });
    expect(await activity.read('2026-12-29', KEY_HASH)).toEqual([]);
  });

  test('an inference key fails with the status only, never the body', async () => {
    const activity = createOpenRouterActivity({
      managementKey: 'sk-or-inference',
      fetch: recorded('inference-key'),
    });
    const error = await activity.read('2026-12-28', KEY_HASH).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ActivityError);
    expect(error).toMatchObject({ status: 403, message: 'OpenRouter activity answered 403' });
  });

  test('an answer of another shape is refused', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(Response.json({ data: [{ date: '2026-12-28' }] })),
    );
    const activity = createOpenRouterActivity({ managementKey: 'mgmt-test', fetch });
    await expect(activity.read('2026-12-28', KEY_HASH)).rejects.toThrow();
  });
});

describe('the comparison of a day', () => {
  test('[F0.8-AC3] a day within 1 % has no mismatch; the dated name and two endpoints count as one model', () => {
    const rows = compareDay(
      '2026-12-28',
      'ai',
      [
        { model: GEMINI_DATED, calls: 50, costUsd: 0.512346, costUnknown: 0 },
        { model: MINI, calls: 8, costUsd: 0.2499, costUnknown: 0 },
        // Failed before any model answered: in the total only.
        { model: null, calls: 2, costUsd: 0, costUnknown: 2 },
      ],
      rowsOf('matches-two-models'),
    );
    expect(rows).toEqual([
      {
        day: '2026-12-28',
        scope: 'ai',
        model: null,
        ourCalls: 60,
        ourCostUsd: 0.762246,
        ourCostUnknown: 2,
        theirRequests: 58,
        theirCostUsd: 0.762346,
        driftUsd: -0.0001,
        driftRatio: expect.closeTo(0.0001 / 0.762346, 9) as number,
        mismatch: false,
      },
      expect.objectContaining({
        model: GEMINI,
        ourCalls: 50,
        theirRequests: 50,
        driftUsd: 0,
        mismatch: false,
      }),
      expect.objectContaining({ model: MINI, driftUsd: -0.0001, mismatch: false }),
    ]);
  });

  test('[F0.8-AC3] a day OpenRouter charged more than we recorded is a mismatch, in total and per model', () => {
    const rows = compareDay(
      '2026-12-29',
      'ai',
      [{ model: GEMINI, calls: 31, costUsd: 0.5, costUnknown: 1 }],
      rowsOf('charged-more-than-recorded'),
    );
    expect(rows).toEqual([
      expect.objectContaining({ model: null, driftUsd: -0.1, ourCostUnknown: 1, mismatch: true }),
      expect.objectContaining({ model: GEMINI, driftUsd: -0.1, mismatch: true }),
    ]);
    expect(rows[0]!.driftRatio).toBeCloseTo(0.1 / 0.6, 9);
  });

  test('a model OpenRouter does not list for the key is all drift', () => {
    const rows = compareDay(
      '2026-12-27',
      'ops',
      [{ model: MINI, calls: 3, costUsd: 0.05, costUnknown: 0 }],
      rowsOf('no-activity'),
    );
    expect(rows).toEqual([
      expect.objectContaining({ model: null, scope: 'ops', driftRatio: 1, mismatch: true }),
      expect.objectContaining({ model: MINI, theirRequests: 0, driftUsd: 0.05, mismatch: true }),
    ]);
  });

  test('a day without calls on either side is one total row of zeros', () => {
    expect(compareDay('2026-12-27', 'ai', [], [])).toEqual([
      expect.objectContaining({
        model: null,
        ourCalls: 0,
        driftUsd: 0,
        driftRatio: 0,
        mismatch: false,
      }),
    ]);
  });

  test('drift under the rounding floor is never a mismatch, even above 1 %', () => {
    const [total] = compareDay(
      '2026-12-27',
      'ai',
      [{ model: MINI, calls: 1, costUsd: 0.0001, costUnknown: 0 }],
      [{ ...rowsOf('matches-two-models')[2]!, date: '2026-12-27', usage: 0.0002, requests: 1 }],
    );
    expect(total!.driftRatio).toBeGreaterThan(DRIFT_RATIO);
    expect(Math.abs(total!.driftUsd)).toBeLessThan(DRIFT_FLOOR_USD);
    expect(total!.mismatch).toBe(false);
  });

  test('just above 1 % and the floor is a mismatch; just below 1 % is not', () => {
    const day = (ours: number) =>
      compareDay(
        '2026-12-27',
        'ai',
        [{ model: MINI, calls: 1, costUsd: ours, costUnknown: 0 }],
        [{ ...rowsOf('matches-two-models')[2]!, date: '2026-12-27', usage: 1, requests: 1 }],
      )[0]!;
    expect(day(0.989).mismatch).toBe(true);
    expect(day(0.991).mismatch).toBe(false);
  });
});

describe('days', () => {
  test('OpenRouter days are completed UTC days, never today', () => {
    // 00:30 in Cairo on 1 January is still 31 December in UTC.
    const now = new Date('2026-12-31T22:30:00Z');
    expect(completedUtcDays(now, 3)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
    expect(recentCairoDays(now, 2)).toEqual(['2026-12-31', '2027-01-01']);
  });

  test('a UTC day is 24 hours from midnight UTC; a Cairo day starts two or three hours before it', () => {
    expect(utcDayBounds('2026-10-29')).toEqual({
      start: new Date('2026-10-29T00:00:00Z'),
      end: new Date('2026-10-30T00:00:00Z'),
    });
    expect(cairoDayBounds('2026-10-29')).toEqual({
      start: new Date('2026-10-28T21:00:00Z'),
      end: new Date('2026-10-29T22:00:00Z'),
    });
    expect(() => utcDayBounds('2026-02-30')).toThrow(RangeError);
    expect(() => cairoDayBounds('yesterday')).toThrow(RangeError);
  });
});
