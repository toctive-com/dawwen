// SPDX-License-Identifier: AGPL-3.0-only
// When the app lock engages (F0.4 "App lock", D-045), as pure functions of the clock.
import {
  choiceOf,
  DEFAULT_LOCK,
  effectiveLock,
  isLoosening,
  parseRecord,
  readSyncedLock,
  serializeRecord,
  shouldLock,
} from '../src/lock/policy';
import { readSettings } from '@dawwen/core';

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 29, 12);
const FIVE = effectiveLock(undefined);

describe('effectiveLock', () => {
  test('[F0.4-AC9] is on after 5 minutes on a fresh install (D-045)', () => {
    expect(DEFAULT_LOCK).toEqual({ app_lock: true, app_lock_after_min: 5 });
    expect(FIVE).toEqual({ isEnabled: true, afterMin: 5 });
  });

  test('the device override wins over the synced default', () => {
    const synced = { app_lock: true, app_lock_after_min: 15 };
    expect(effectiveLock(undefined, synced)).toEqual({ isEnabled: true, afterMin: 15 });
    expect(effectiveLock(1, synced)).toEqual({ isEnabled: true, afterMin: 1 });
    expect(effectiveLock('off', synced)).toEqual({ isEnabled: false, afterMin: 0 });
    expect(effectiveLock(0, { app_lock: false, app_lock_after_min: 5 })).toEqual({
      isEnabled: true,
      afterMin: 0,
    });
    expect(effectiveLock(undefined, { app_lock: false, app_lock_after_min: 5 }).isEnabled).toBe(
      false,
    );
  });

  test('shows the effective lock as a choice, also a synced value outside the choices', () => {
    expect(choiceOf(FIVE)).toBe(5);
    expect(choiceOf({ isEnabled: false, afterMin: 0 })).toBe('off');
    expect(choiceOf({ isEnabled: true, afterMin: 30 })).toBe(30);
  });
});

describe('isLoosening', () => {
  test.each([
    [FIVE, effectiveLock('off'), true],
    [FIVE, effectiveLock(15), true],
    [FIVE, effectiveLock(1), false],
    [FIVE, effectiveLock(0), false],
    [effectiveLock('off'), FIVE, false],
    [FIVE, FIVE, false],
  ])('%j → %j: %s', (from, to, expected) => {
    expect(isLoosening(from, to)).toBe(expected);
  });
});

describe('shouldLock', () => {
  const away = (minutes: number) => ({ isLocked: false, backgroundAt: NOW - minutes * MIN });

  test('[F0.4-AC9] locks after 5 minutes in the background, not before', () => {
    expect(shouldLock(away(4.99), FIVE, NOW)).toBe(false);
    expect(shouldLock(away(5), FIVE, NOW)).toBe(true);
    expect(shouldLock(away(60), FIVE, NOW)).toBe(true);
  });

  test('"immediately" locks after any absence', () => {
    expect(shouldLock(away(0), effectiveLock(0), NOW)).toBe(true);
  });

  test('never locks when the lock is off', () => {
    expect(shouldLock(away(600), effectiveLock('off'), NOW)).toBe(false);
    expect(shouldLock(undefined, effectiveLock('off'), NOW)).toBe(false);
  });

  test('fails closed: a missing record, a lock that was on, or a clock that went back', () => {
    expect(shouldLock(undefined, FIVE, NOW)).toBe(true);
    expect(shouldLock({ isLocked: true, backgroundAt: NOW }, FIVE, NOW)).toBe(true);
    expect(shouldLock({ isLocked: false, backgroundAt: NOW + MIN }, FIVE, NOW)).toBe(true);
  });

  test('a cold start without a background time locks; a resume without one does not', () => {
    expect(shouldLock({ isLocked: false }, FIVE, NOW, { isColdStart: true })).toBe(true);
    expect(shouldLock({ isLocked: false }, FIVE, NOW)).toBe(false);
  });
});

describe('the record', () => {
  test('survives a round trip through the secure store', () => {
    const record = {
      isLocked: true,
      backgroundAt: NOW,
      override: 15 as const,
      synced: { app_lock: true, app_lock_after_min: 1 },
    };
    expect(parseRecord(serializeRecord(record))).toEqual(record);
    expect(parseRecord(serializeRecord({ isLocked: false, override: 'off' }))).toEqual({
      isLocked: false,
      override: 'off',
    });
  });

  test.each([null, '', '{', '[]', '{"v":2,"isLocked":false}', '{"v":1,"isLocked":"no"}'])(
    'reads %j as no record, which locks',
    (raw) => {
      expect(parseRecord(raw)).toBeUndefined();
    },
  );

  test('refuses an override that is not a choice', () => {
    expect(parseRecord('{"v":1,"isLocked":false,"override":7}')).toBeUndefined();
  });
});

describe('readSyncedLock', () => {
  test.each([
    [undefined, DEFAULT_LOCK],
    [null, DEFAULT_LOCK],
    ['text', DEFAULT_LOCK],
    [{ v: 1 }, DEFAULT_LOCK],
    [
      { v: 1, app_lock: false, app_lock_after_min: 15 },
      { app_lock: false, app_lock_after_min: 15 },
    ],
    [{ app_lock: 'no', app_lock_after_min: 61 }, DEFAULT_LOCK],
    [
      { app_lock: false, app_lock_after_min: 2.5 },
      { app_lock: false, app_lock_after_min: 5 },
    ],
  ])('reads %j as %j, like readSettings of the core', (stored, expected) => {
    expect(readSyncedLock(stored)).toEqual(expected);
  });

  test('agrees with readSettings of the core', () => {
    const stored = { v: 1, app_lock: false, app_lock_after_min: 1, lock_screen_capture: false };
    expect(readSyncedLock(stored)).toEqual({ app_lock: false, app_lock_after_min: 1 });
    expect(readSettings('security_prefs', stored)).toMatchObject(readSyncedLock(stored));
    expect(readSettings('security_prefs', { v: 1 })).toMatchObject(readSyncedLock({ v: 1 }));
  });
});
