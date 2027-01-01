// SPDX-License-Identifier: AGPL-3.0-only
// How each platform confirms its owner and keeps the lock record (F0.4 "App lock"): the phone's answers, the desktop's
// commands of apps/desktop/src-tauri/src/app_lock.rs, and a browser, which has no app lock.
import { isTauri } from '@tauri-apps/api/core';
import { followAppState } from '../src/lock/app-state.ts';
import type { LockController } from '../src/lock/controller';
import {
  createAuthenticator as desktopAuthenticator,
  createLockStore as desktopStore,
  type DesktopBridge,
  isBrowser,
} from '../src/lock/platform.ts';
import { resultOf } from '../src/lock/platform.native';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false), invoke: jest.fn() }));

const PROMPT = { reason: 'Unlock Dawwen', cancel: 'Cancel' };

describe('the phone', () => {
  test.each([
    [{ success: true }, 'success'],
    [{ success: false, error: 'user_cancel' }, 'cancelled'],
    [{ success: false, error: 'system_cancel' }, 'cancelled'],
    [{ success: false, error: 'passcode_not_set' }, 'unavailable'],
    [{ success: false, error: 'not_available' }, 'unavailable'],
    // Android: the screen lock was removed. The controller checks again before it believes it.
    [{ success: false, error: 'not_enrolled' }, 'unavailable'],
    [{ success: false, error: 'authentication_failed' }, 'failed'],
    [{ success: false, error: 'lockout' }, 'failed'],
  ] as const)('reads %j as %s', (result, expected) => {
    expect(resultOf(result)).toBe(expected);
  });
});

describe('a browser', () => {
  test('has no app lock (F0.4: no OS biometric API)', async () => {
    expect(isBrowser()).toBe(true);
    const authenticator = desktopAuthenticator();
    await expect(authenticator.isAvailable()).resolves.toBe(false);
    await expect(authenticator.authenticate(PROMPT)).resolves.toBe('unavailable');
    const store = desktopStore();
    await store.write('x');
    await expect(store.read()).resolves.toBeNull();
  });
});

describe('the desktop app', () => {
  beforeEach(() => {
    jest.mocked(isTauri).mockReturnValue(true);
  });
  afterEach(() => {
    jest.mocked(isTauri).mockReturnValue(false);
  });

  const bridge = (answers: Record<string, unknown>) => {
    const invoke = jest.fn((command: string) =>
      command in answers
        ? answers[command] instanceof Error
          ? Promise.reject(answers[command])
          : Promise.resolve(answers[command])
        : Promise.reject(new Error('unknown')),
    );
    return { invoke: invoke as unknown as DesktopBridge['invoke'], calls: invoke.mock.calls };
  };

  test('asks the system with the reason in the language of the app', async () => {
    const { invoke, calls } = bridge({
      app_lock_available: true,
      app_lock_authenticate: 'success',
    });
    const authenticator = desktopAuthenticator({ invoke });
    await expect(authenticator.isAvailable()).resolves.toBe(true);
    await expect(authenticator.authenticate(PROMPT)).resolves.toBe('success');
    expect(calls).toContainEqual(['app_lock_authenticate', { reason: 'Unlock Dawwen' }]);
  });

  test('an unknown or failed answer never opens the app', async () => {
    const odd = desktopAuthenticator(bridge({ app_lock_authenticate: 'yes' }));
    await expect(odd.authenticate(PROMPT)).resolves.toBe('failed');
    const broken = desktopAuthenticator(bridge({}));
    await expect(broken.authenticate(PROMPT)).resolves.toBe('failed');
    // A broken bridge reaches the controller as an error, which it treats as a device that can lock.
    await expect(broken.isAvailable()).rejects.toThrow('unknown');
  });

  test('keeps the record in the system keychain, or in memory without one', async () => {
    const { invoke, calls } = bridge({ keychain_read: '{"v":1}', keychain_write: undefined });
    const store = desktopStore({ invoke });
    await expect(store.read()).resolves.toBe('{"v":1}');
    await store.write('{"v":1,"isLocked":true}');
    expect(calls).toContainEqual([
      'keychain_write',
      { name: 'lock', value: '{"v":1,"isLocked":true}' },
    ]);

    const memory = desktopStore(bridge({}));
    await expect(memory.read()).resolves.toBeNull();
    await memory.write('kept');
    await expect(memory.read()).resolves.toBe('kept');
  });

  test('another app taking the focus starts the timer; a hidden window is covered too', () => {
    const lock = { backgrounded: jest.fn(), resumed: jest.fn() };
    const handlers = new Map<string, () => void>();
    const document = {
      visibilityState: 'visible',
      hasFocus: () => true,
      addEventListener: (type: string, handler: () => void) => handlers.set(`doc:${type}`, handler),
      removeEventListener: (type: string) => handlers.delete(`doc:${type}`),
    };
    const target = {
      document,
      addEventListener: (type: string, handler: () => void) => handlers.set(type, handler),
      removeEventListener: (type: string) => handlers.delete(type),
    } as unknown as Window;
    const stop = followAppState(lock as unknown as LockController, target);
    handlers.get('blur')?.();
    expect(lock.backgrounded).toHaveBeenLastCalledWith({ isCovered: false });
    document.visibilityState = 'hidden';
    handlers.get('doc:visibilitychange')?.();
    expect(lock.backgrounded).toHaveBeenLastCalledWith();
    document.visibilityState = 'visible';
    handlers.get('doc:visibilitychange')?.();
    handlers.get('focus')?.();
    expect(lock.resumed).toHaveBeenCalledTimes(2);
    stop();
    expect(handlers.size).toBe(0);
  });

  test('a browser follows nothing', () => {
    jest.mocked(isTauri).mockReturnValue(false);
    const addEventListener = jest.fn();
    followAppState({} as LockController, { addEventListener } as unknown as Window)();
    expect(addEventListener).not.toHaveBeenCalled();
  });
});
