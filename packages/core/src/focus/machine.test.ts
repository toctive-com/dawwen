// SPDX-License-Identifier: AGPL-3.0-only
// The state machine of a focus session and its clock (F5.7, T5.7-02): every step from every state, the pause
// accounting, and the auto-end rules in the owner's day in Cairo (Fajr or midnight rollover).
import { describe, expect, test } from 'vitest';
import { CommandError } from '../commands/errors.js';
import { focusStateSchema } from '../enums.js';
import { readSettings } from '../settings/groups.js';
import { CAIRO, prayerTimesAt } from '../time/prayer.js';
import type { UserDayContext } from '../time/relative.js';
import { toLocal } from '../time/zone.js';
import {
  AUTO_END_CONFIDENCE,
  autoEndOf,
  closingStretch,
  extendedEnd,
  FOCUS_OVERDUE_MS,
  FOCUS_TRANSITIONS,
  type FocusClock,
  type FocusStep,
  focusTransition,
  pausedAfter,
  plannedEnd,
  stretchStart,
  userDayEnd,
} from './machine.js';

const MINUTE = 60_000;
const plus = (moment: string, minutes: number) =>
  new Date(Date.parse(moment) + minutes * MINUTE).toISOString();

const STEPS: FocusStep[] = ['pause', 'resume', 'stop', 'move', 'extend', 'edit'];

const clock = (fields: Partial<FocusClock> = {}): FocusClock => ({
  mode: 'focus',
  state: 'active',
  started_at: '2026-12-20T07:00:00.000Z',
  planned_end_at: null,
  paused_at: null,
  paused_ms: 0,
  ...fields,
});

const cairo = (dayRollover: 'fajr' | 'midnight' = 'fajr'): UserDayContext => ({
  zone: 'Africa/Cairo',
  time_prefs: readSettings('time_prefs', { day_rollover: dayRollover }),
  prayer_times: prayerTimesAt(CAIRO, 'egyptian'),
});

describe('[F5.7] the steps of a session', () => {
  test.each([
    ['active', 'pause', 'paused'],
    ['active', 'resume', 'active'],
    ['active', 'stop', 'ended'],
    ['active', 'move', 'ended'],
    ['active', 'extend', 'active'],
    ['active', 'edit', 'active'],
    ['paused', 'pause', 'paused'],
    ['paused', 'resume', 'active'],
    ['paused', 'stop', 'ended'],
    ['paused', 'move', 'ended'],
    ['paused', 'extend', 'paused'],
    ['paused', 'edit', 'paused'],
  ] as const)('%s + %s → %s', (state, step, next) => {
    expect(focusTransition(state, step)).toBe(next);
  });

  test.each(STEPS)('an ended session refuses %s: ended is final', (step) => {
    const refusal = (() => {
      try {
        focusTransition('ended', step);
        return undefined;
      } catch (error) {
        return error;
      }
    })();
    expect(refusal).toBeInstanceOf(CommandError);
    expect(refusal).toMatchObject({
      code: 'E_STATUS_TRANSITION',
      fields: ['focus_sessions', 'state'],
    });
  });

  test('the table names every state and, for an open one, every step', () => {
    expect(Object.keys(FOCUS_TRANSITIONS).sort()).toEqual([...focusStateSchema.options].sort());
    for (const state of ['active', 'paused'] as const) {
      expect(Object.keys(FOCUS_TRANSITIONS[state]).sort()).toEqual([...STEPS].sort());
    }
    expect(FOCUS_TRANSITIONS.ended).toEqual({});
  });
});

describe('[F5.7-AC2] the clock: stretches and pauses', () => {
  test('the running stretch starts after what was logged and the pauses before it', () => {
    const session = clock({ paused_ms: 10 * MINUTE });
    expect(new Date(stretchStart(session, 20 * MINUTE)).toISOString()).toBe(
      plus(session.started_at, 30),
    );
  });

  test('a pause or a stop closes the running stretch; a paused session has none to close', () => {
    const session = clock({ paused_ms: 10 * MINUTE });
    expect(closingStretch(session, 20 * MINUTE, plus(session.started_at, 60))).toEqual({
      started_at: plus(session.started_at, 30),
      ended_at: plus(session.started_at, 60),
    });
    const paused = clock({ state: 'paused', paused_at: plus(session.started_at, 20) });
    expect(closingStretch(paused, 20 * MINUTE, plus(session.started_at, 60))).toBeNull();
  });

  test('a stretch is cut at an auto-end, and none is logged when nothing is left of it', () => {
    const session = clock();
    expect(
      closingStretch(session, 0, plus(session.started_at, 200), plus(session.started_at, 25)),
    ).toEqual({ started_at: session.started_at, ended_at: plus(session.started_at, 25) });
    expect(
      closingStretch(
        session,
        30 * MINUTE,
        plus(session.started_at, 200),
        plus(session.started_at, 25),
      ),
    ).toBeNull();
    // A pause at the very start logs no empty span.
    expect(closingStretch(session, 0, session.started_at)).toBeNull();
  });

  test('a resume adds the pause to paused_ms, and a clock behind the pause adds nothing', () => {
    const paused = clock({
      state: 'paused',
      paused_at: '2026-12-20T07:20:00.000Z',
      paused_ms: 5 * MINUTE,
    });
    expect(pausedAfter(paused, '2026-12-20T07:30:00.000Z')).toBe(15 * MINUTE);
    expect(pausedAfter(paused, '2026-12-20T07:10:00.000Z')).toBe(5 * MINUTE);
    expect(pausedAfter(clock({ paused_ms: 5 * MINUTE }), '2026-12-20T09:00:00.000Z')).toBe(
      5 * MINUTE,
    );
  });

  test('«كمّل» moves the planned end past the later of it and now; an open-ended session stays open', () => {
    const session = clock({ planned_end_at: '2026-12-20T07:50:00.000Z' });
    expect(extendedEnd(session, '2026-12-20T07:45:00.000Z', 15)).toBe('2026-12-20T08:05:00.000Z');
    expect(extendedEnd(session, '2026-12-20T07:55:00.000Z', 15)).toBe('2026-12-20T08:10:00.000Z');
    expect(extendedEnd(clock(), '2026-12-20T07:55:00.000Z', 15)).toBeNull();
    expect(plannedEnd('2026-12-20T07:00:00.000Z', 50)).toBe('2026-12-20T07:50:00.000Z');
    expect(plannedEnd('2026-12-20T07:00:00.000Z', null)).toBeNull();
  });
});

describe('[F5.7] auto-end of a forgotten session', () => {
  const planned = clock({ planned_end_at: '2026-12-20T07:50:00.000Z' });
  const endOf = planned.planned_end_at ?? '';

  const overdue = (moment: string) =>
    new Date(Date.parse(moment) + FOCUS_OVERDUE_MS + 1).toISOString();

  test('up to 2 h past the planned end the session runs on', () => {
    const at = new Date(Date.parse(endOf) + FOCUS_OVERDUE_MS).toISOString();
    expect(autoEndOf(planned, at, planned.started_at, cairo())).toBeNull();
  });

  test('more than 2 h past it, it ends at the planned end with half confidence, paused or not', () => {
    const expected = { ended_at: endOf, confidence: AUTO_END_CONFIDENCE };
    expect(autoEndOf(planned, overdue(endOf), planned.started_at, cairo())).toEqual(expected);
    const pausedAt = '2026-12-20T07:40:00.000Z';
    const paused = { ...planned, state: 'paused' as const, paused_at: pausedAt };
    expect(autoEndOf(paused, overdue(endOf), pausedAt, cairo())).toEqual(expected);
  });

  test('a pause after the planned end moves the end and the grace to it: no entry ends after the session', () => {
    // A 50-minute session paused at +110 logged 07:00–08:50; its end is the pause, not 07:50.
    const pausedAt = plus(planned.started_at, 110);
    const paused = { ...planned, state: 'paused' as const, paused_at: pausedAt };
    expect(autoEndOf(paused, overdue(endOf), pausedAt, cairo())).toBeNull();
    expect(autoEndOf(paused, overdue(pausedAt), pausedAt, cairo())).toEqual({
      ended_at: pausedAt,
      confidence: AUTO_END_CONFIDENCE,
    });
  });

  test('a resume after the planned end ends it at the resume, so its net time is never negative', () => {
    // Paused 07:30–08:00 after 30 minutes: the running stretch starts at 08:00, after the planned end.
    const resumed = { ...planned, paused_ms: 30 * MINUTE };
    const resumedAt = new Date(stretchStart(resumed, 30 * MINUTE)).toISOString();
    expect(resumedAt).toBe('2026-12-20T08:00:00.000Z');
    const auto = autoEndOf(resumed, overdue(resumedAt), resumedAt, cairo());
    expect(auto).toEqual({ ended_at: resumedAt, confidence: AUTO_END_CONFIDENCE });
    const net =
      Date.parse(auto?.ended_at ?? '') - Date.parse(resumed.started_at) - resumed.paused_ms;
    expect(net).toBe(30 * MINUTE);
    expect(closingStretch(resumed, 30 * MINUTE, overdue(resumedAt), auto?.ended_at)).toBeNull();
  });

  test('a timer has the rules of F6.5, and an ended session has nothing to end', () => {
    const far = '2026-12-22T07:00:00.000Z';
    expect(autoEndOf({ ...planned, mode: 'timer' }, far, far, cairo())).toBeNull();
    expect(autoEndOf({ ...planned, state: 'ended' }, far, far, cairo())).toBeNull();
  });

  // Cairo in December is UTC+2, far from the clock changes of April and October: the day ends at Fajr, about 05:10.
  test('[D-037] the owner’s day in Cairo ends at the next Fajr, and the hours before Fajr belong to the day before', () => {
    const fajr = userDayEnd(new Date('2026-12-20T07:00:00.000Z'), cairo());
    expect(fajr.toISOString().slice(0, 10)).toBe('2026-12-21');
    expect(fajr.getTime()).toBe(
      prayerTimesAt(CAIRO, 'egyptian')({ year: 2026, month: 12, day: 21 }).fajr.getTime(),
    );
    const local = toLocal(fajr, 'Africa/Cairo');
    expect(local.hour * 60 + local.minute).toBeGreaterThan(4 * 60 + 45);
    expect(local.hour * 60 + local.minute).toBeLessThan(5 * 60 + 30);
    // 01:30 on the 21st, Cairo time, is still the 20th: its day ends at the Fajr of the 21st too.
    expect(userDayEnd(new Date('2026-12-20T23:30:00.000Z'), cairo())).toEqual(fajr);
  });

  test('[D-037] with a midnight rollover the day ends at 00:00 Cairo time, 22:00 UTC in winter', () => {
    expect(userDayEnd(new Date('2026-12-20T07:00:00.000Z'), cairo('midnight')).toISOString()).toBe(
      '2026-12-20T22:00:00.000Z',
    );
    // Summer time (UTC+3), away from its changes: 21:00 UTC.
    expect(userDayEnd(new Date('2026-07-15T07:00:00.000Z'), cairo('midnight')).toISOString()).toBe(
      '2026-07-15T21:00:00.000Z',
    );
  });

  describe('an open-ended session forgotten overnight', () => {
    // Started 21:00 Cairo on the 20th; the owner last paused it at 23:15.
    const evening = clock({ started_at: '2026-12-20T19:00:00.000Z' });
    const fajr = userDayEnd(new Date(evening.started_at), cairo());
    const lastTouch = '2026-12-20T21:15:00.000Z';

    test('runs on until the day rolls over at Fajr', () => {
      const before = new Date(fajr.getTime() - 1).toISOString();
      expect(autoEndOf(evening, before, lastTouch, cairo())).toBeNull();
    });

    test('ends at the last interaction once the day rolled over', () => {
      expect(autoEndOf(evening, fajr.toISOString(), lastTouch, cairo())).toEqual({
        ended_at: lastTouch,
        confidence: AUTO_END_CONFIDENCE,
      });
    });

    test('a touch after the rollover starts the count again from its own day; it never ends before its start', () => {
      const late = new Date(fajr.getTime() + 60 * MINUTE).toISOString();
      expect(autoEndOf(evening, late, late, cairo())).toBeNull();
      const nextFajr = userDayEnd(new Date(late), cairo());
      expect(nextFajr.getTime()).toBeGreaterThan(fajr.getTime());
      expect(autoEndOf(evening, nextFajr.toISOString(), late, cairo())?.ended_at).toBe(late);
      expect(autoEndOf(evening, late, '2026-12-20T18:00:00.000Z', cairo())?.ended_at).toBe(
        evening.started_at,
      );
    });

    test('with a midnight rollover it ends at the first midnight after the start', () => {
      const midnight = '2026-12-20T22:00:00.000Z';
      expect(autoEndOf(evening, plus(midnight, -1), lastTouch, cairo('midnight'))).toBeNull();
      expect(autoEndOf(evening, midnight, lastTouch, cairo('midnight'))?.ended_at).toBe(lastTouch);
    });
  });
});
