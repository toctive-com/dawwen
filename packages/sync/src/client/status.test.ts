// SPDX-License-Identifier: AGPL-3.0-only
// What the indicator, the row "N تعديلات مستنية تحديث" and the `sync_rejected` notice make of a state (T0.5-10).
import { describe, expect, test } from 'vitest';
import {
  IDLE_SYNC_STATE,
  isRejectedNoticeDue,
  syncIndicator,
  type SyncState,
  waitingForUpdate,
} from './status.js';

const SYNCED: SyncState = {
  ...IDLE_SYNC_STATE,
  connected: true,
  hasSynced: true,
  lastSyncedAt: '2026-12-24T10:00:00.000Z',
};
const state = (change: Partial<SyncState>): SyncState => ({ ...SYNCED, ...change });

describe('syncIndicator', () => {
  test.each<[string, Partial<SyncState>, ReturnType<typeof syncIndicator>]>([
    ['everything arrived and nothing waits', {}, 'synced'],
    ['a command waits for its upload', { pending: 2 }, 'syncing'],
    ['an upload runs', { uploading: true }, 'syncing'],
    ['a download runs', { downloading: true }, 'syncing'],
    ['the first download has not ended', { hasSynced: false }, 'syncing'],
    ['the first attempt to connect runs', { connected: false, connecting: true }, 'syncing'],
    ['nothing connects', { connected: false }, 'offline'],
    [
      'an attempt runs again after one failed',
      { connected: false, connecting: true, downloadFailed: true },
      'offline',
    ],
    ['offline with commands waiting', { connected: false, pending: 3 }, 'offline'],
    ['the stream works but the uploads fail', { uploadFailed: true, pending: 1 }, 'error'],
    ['the server refuses this build', { updateRequired: true }, 'error'],
    ['[F0.5-AC12] a command waits for an update, nothing else waits', { kept: 1 }, 'error'],
    ['the server refuses this build, offline', { connected: false, updateRequired: true }, 'error'],
  ])('%s: %s', (_, change, expected) => {
    expect(syncIndicator(state(change))).toBe(expected);
  });

  test('a device that has not reported anything yet is offline', () => {
    expect(syncIndicator(IDLE_SYNC_STATE)).toBe('offline');
  });
});

describe('waitingForUpdate', () => {
  test('[F0.5-AC12] counts the kept commands', () => {
    expect(waitingForUpdate(state({ kept: 2, pending: 4 }))).toBe(2);
  });

  test('[F0.5-AC12] not the queue while the server refuses this build: a 426 moves it to the kept ones', () => {
    expect(waitingForUpdate(state({ kept: 2, pending: 4, updateRequired: true }))).toBe(2);
  });
});

describe('isRejectedNoticeDue', () => {
  test('[F0.5-AC12] when the server keeps a command back', () => {
    expect(isRejectedNoticeDue(state({ kept: 1 }), state({ kept: 2 }))).toBe(true);
  });

  test('[F0.5-AC12] when a refused build moves its commands to the kept ones', () => {
    const refused = state({ updateRequired: true, kept: 1 });
    expect(isRejectedNoticeDue(state({ pending: 1 }), refused)).toBe(true);
    // The 426 is reported before the queue has moved.
    expect(isRejectedNoticeDue(state({ updateRequired: true, pending: 1 }), refused)).toBe(true);
  });

  test('not while the build is refused and its queue waits, or before anything was kept', () => {
    expect(
      isRejectedNoticeDue(state({ pending: 1 }), state({ pending: 1, updateRequired: true })),
    ).toBe(false);
    const refused = state({ updateRequired: true, kept: 1 });
    expect(isRejectedNoticeDue(refused, { ...refused, kept: 2 })).toBe(false);
  });

  test('[F0.5-AC12] once while changes are held for an update, also before the server says the build is refused', () => {
    const held = state({ kept: 1, heldForUpdate: true });
    expect(isRejectedNoticeDue(state({ pending: 1 }), held)).toBe(true);
    expect(isRejectedNoticeDue(held, { ...held, kept: 2 })).toBe(false);
    // A refusal of the server on its own is told each time.
    expect(isRejectedNoticeDue(state({ kept: 1 }), state({ kept: 2 }))).toBe(true);
  });

  test('not for what was kept before this start', () => {
    expect(isRejectedNoticeDue(IDLE_SYNC_STATE, state({ kept: 3 }))).toBe(false);
  });

  test('not when kept commands go again after an update, nor for other changes', () => {
    expect(isRejectedNoticeDue(state({ kept: 3 }), state({ kept: 0, pending: 3 }))).toBe(false);
    expect(isRejectedNoticeDue(state({}), state({ connected: false, pending: 5 }))).toBe(false);
  });
});
