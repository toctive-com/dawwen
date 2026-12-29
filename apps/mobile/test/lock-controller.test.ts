// SPDX-License-Identifier: AGPL-3.0-only
// The app lock of one device with a fake clock, store and OS prompt (F0.4 "App lock", D-045).
import {
  type AuthResult,
  type Authenticator,
  LockController,
  type LockStore,
} from '../src/lock/controller';
import { parseRecord, serializeRecord } from '../src/lock/policy';

const MIN = 60_000;
const PROMPT = { reason: 'Unlock', cancel: 'Cancel' };

function setup({
  stored = null as string | null,
  isAvailable = true,
  answers = [] as AuthResult[],
  startAt = Date.UTC(2026, 11, 29, 12),
} = {}) {
  let now = startAt;
  const disk = { value: stored };
  const store: LockStore = {
    read: () => Promise.resolve(disk.value),
    write: (value) => {
      disk.value = value;
      return Promise.resolve();
    },
  };
  const authenticate = jest.fn((_prompt: { reason: string }) =>
    Promise.resolve(answers.shift() ?? 'success'),
  );
  const authenticator = {
    isAvailable: jest.fn<Promise<boolean>, []>(() => Promise.resolve(isAvailable)),
    authenticate,
  } satisfies Authenticator;
  const lock = new LockController({ store, authenticator, now: () => now });
  return {
    lock,
    disk,
    authenticate,
    authenticator,
    tick: (minutes: number) => {
      now += minutes * MIN;
    },
    /** A new process that reads what this one wrote. */
    restart: async (options: { isAvailable?: boolean; answers?: AuthResult[] } = {}) => {
      await lock.flushed();
      const next = setup({ stored: disk.value, startAt: now, ...options });
      await next.lock.start();
      return next;
    },
  };
}

test('[F0.4-AC9] locks after 5 minutes in the background and opens only with the OS prompt', async () => {
  const { lock, tick, authenticate } = setup({ answers: ['cancelled', 'failed', 'success'] });
  await lock.start();
  lock.signedIn();
  expect(lock.current.status).toBe('unlocked');

  lock.backgrounded();
  tick(4);
  lock.resumed();
  expect(lock.current.status).toBe('unlocked');

  lock.backgrounded();
  tick(5);
  lock.resumed();
  expect(lock.current.status).toBe('locked');

  await expect(lock.unlock(PROMPT)).resolves.toBe('cancelled');
  await expect(lock.unlock(PROMPT)).resolves.toBe('failed');
  expect(lock.current.status).toBe('locked');
  await expect(lock.unlock(PROMPT)).resolves.toBe('success');
  expect(lock.current.status).toBe('unlocked');
  expect(authenticate).toHaveBeenCalledWith(PROMPT);
});

test('covers the app while it is off the screen, so the app switcher shows no notes', async () => {
  const { lock } = setup();
  await lock.start();
  lock.covered();
  expect(lock.current.isCovered).toBe(true);
  lock.resumed();
  expect(lock.current.isCovered).toBe(false);
  lock.backgrounded();
  expect(lock.current.isCovered).toBe(true);
});

describe('across a killed app', () => {
  test('the background time survives in the secure store', async () => {
    const first = setup();
    await first.lock.start();
    first.lock.signedIn();
    first.lock.backgrounded();
    first.tick(6);
    // The OS kills the app in the background; the next start reads the time it left.
    const second = await first.restart();
    expect(second.lock.current.status).toBe('locked');
  });

  test('a short absence does not lock after a restart', async () => {
    const first = setup();
    await first.lock.start();
    first.lock.signedIn();
    first.lock.backgrounded();
    first.tick(1);
    const second = await first.restart();
    expect(second.lock.current.status).toBe('unlocked');
  });

  test('a locked app stays locked however short the absence', async () => {
    const first = setup();
    await first.lock.start();
    expect(first.lock.current.status).toBe('locked'); // nothing stored yet: fails closed
    first.lock.backgrounded();
    const second = await first.restart();
    expect(second.lock.current.status).toBe('locked');
  });

  test('an app that ended on the screen locks at the next start', async () => {
    const first = setup();
    await first.lock.start();
    first.lock.signedIn();
    const second = await first.restart();
    expect(second.lock.current.status).toBe('locked');
  });

  test('an unreadable record locks', async () => {
    const { lock } = setup({ stored: 'garbage' });
    await lock.start();
    expect(lock.current.status).toBe('locked');
  });
});

test('a device without a passcode cannot lock, so it never shuts its owner out', async () => {
  const { lock } = setup({ isAvailable: false });
  await lock.start();
  expect(lock.current).toMatchObject({ status: 'unlocked', isAvailable: false });
  lock.backgrounded();
  lock.resumed();
  expect(lock.current.status).toBe('unlocked');
});

describe('"unavailable" from the prompt', () => {
  test('opens only when the device really has no screen lock any more', async () => {
    const { lock, authenticator } = setup({ answers: ['unavailable'] });
    await lock.start();
    authenticator.isAvailable.mockResolvedValue(false);
    await expect(lock.unlock(PROMPT)).resolves.toBe('unavailable');
    expect(lock.current).toMatchObject({ status: 'unlocked', isAvailable: false });
  });

  test('stays locked when the device can still lock (a killed polkit agent, a busy sensor)', async () => {
    const { lock } = setup({ answers: ['unavailable', 'unavailable'] });
    await lock.start();
    await expect(lock.unlock(PROMPT)).resolves.toBe('failed');
    await expect(lock.unlock(PROMPT)).resolves.toBe('failed');
    expect(lock.current).toMatchObject({ status: 'locked', isAvailable: true });
  });

  test('stays locked when the second check fails', async () => {
    const { lock, authenticator } = setup({ answers: ['unavailable'] });
    await lock.start();
    authenticator.isAvailable.mockRejectedValue(new Error('no answer'));
    await expect(lock.unlock(PROMPT)).resolves.toBe('failed');
    expect(lock.current.status).toBe('locked');
  });
});

describe('a background while the last record is read (slow Keychain, desktop keychain prompt)', () => {
  /** A store whose read answers only when the test says so. */
  const AT = Date.UTC(2026, 11, 29, 12);
  const left = (minutes: number) =>
    serializeRecord({ isLocked: false, backgroundAt: AT - minutes * MIN });

  function slow(stored: string) {
    let answer: (value: string | null) => void = () => undefined;
    let now = AT;
    const lock = new LockController({
      store: {
        read: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
        write: () => Promise.resolve(),
      },
      authenticator: {
        isAvailable: () => Promise.resolve(true),
        authenticate: () => Promise.resolve('cancelled'),
      },
      now: () => now,
    });
    return {
      lock,
      start: async (during: () => void) => {
        const starting = lock.start();
        during();
        answer(stored);
        await starting;
      },
      tick: (minutes: number) => {
        now += minutes * MIN;
      },
    };
  }

  test('never shortens a long stored absence', async () => {
    const { lock, start } = slow(left(180));
    await start(() => lock.backgrounded());
    expect(lock.current.status).toBe('locked');
  });

  test('an app that ended on the screen still locks', async () => {
    const { lock, start } = slow(serializeRecord({ isLocked: false }));
    await start(() => lock.backgrounded({ isCovered: false }));
    expect(lock.current.status).toBe('locked');
  });

  test('keeps counting the absence from the older time until the app comes back', async () => {
    const { lock, start, tick } = slow(left(1));
    await start(() => lock.backgrounded());
    expect(lock.current.status).toBe('unlocked');
    tick(60);
    lock.resumed();
    expect(lock.current.status).toBe('locked');
  });

  test('a short absence that ends soon stays open', async () => {
    const { lock, start, tick } = slow(left(1));
    await start(() => lock.backgrounded());
    tick(1);
    lock.resumed();
    expect(lock.current.status).toBe('unlocked');
  });
});

test('a prompt of the setting does not stop the timer', async () => {
  let finish: (result: AuthResult) => void = () => undefined;
  const { lock, authenticate, tick } = setup();
  await lock.start();
  lock.signedIn();
  authenticate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const choosing = lock.choose('off', PROMPT);
  // The owner goes home while the prompt is up, and comes back an hour later.
  lock.backgrounded();
  finish('cancelled');
  await choosing;
  tick(60);
  lock.resumed();
  expect(lock.current).toMatchObject({ status: 'locked', override: undefined });
});

test('the passcode screen of the system does not start the timer (Android, "immediately")', async () => {
  let finish: (result: AuthResult) => void = () => undefined;
  const { lock, authenticate } = setup();
  authenticate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await lock.start();
  await lock.choose(0, PROMPT);
  const unlocking = lock.unlock(PROMPT);
  expect(lock.current.isAuthenticating).toBe(true);
  // Android shows the device passcode as another activity: the app goes to the background.
  lock.backgrounded();
  finish('success');
  await unlocking;
  lock.resumed();
  expect(lock.current.status).toBe('unlocked');
});

test('a second unlock while the prompt is open does nothing', async () => {
  const { lock, authenticate } = setup();
  authenticate.mockImplementationOnce(() => new Promise(() => undefined));
  await lock.start();
  void lock.unlock(PROMPT);
  await expect(lock.unlock(PROMPT)).resolves.toBe('cancelled');
  expect(authenticate).toHaveBeenCalledTimes(1);
});

describe('the setting', () => {
  test('a stricter choice needs no prompt; off or a longer wait does', async () => {
    const { lock, authenticate } = setup({ answers: ['cancelled', 'success'] });
    await lock.start();
    lock.signedIn();
    await expect(lock.choose(1, PROMPT)).resolves.toBe('success');
    expect(authenticate).not.toHaveBeenCalled();
    expect(lock.current.lock).toEqual({ isEnabled: true, afterMin: 1 });

    await expect(lock.choose('off', PROMPT)).resolves.toBe('cancelled');
    expect(lock.current.override).toBe(1);
    await expect(lock.choose('off', PROMPT)).resolves.toBe('success');
    expect(lock.current).toMatchObject({ override: 'off', lock: { isEnabled: false } });
  });

  test('the override stays on this device and survives a restart', async () => {
    const first = setup();
    await first.lock.start();
    first.lock.signedIn();
    await first.lock.choose(15, PROMPT);
    first.lock.backgrounded();
    first.tick(10);
    const second = await first.restart();
    expect(second.lock.current).toMatchObject({ status: 'unlocked', override: 15 });
  });

  test('follows the synced default until the device overrides it', async () => {
    const { lock, disk } = setup();
    await lock.start();
    lock.adoptSynced({ app_lock: true, app_lock_after_min: 15 });
    expect(lock.current.lock).toEqual({ isEnabled: true, afterMin: 15 });
    await lock.flushed();
    expect(parseRecord(disk.value)?.synced).toEqual({ app_lock: true, app_lock_after_min: 15 });
    await lock.choose(undefined, PROMPT);
    expect(lock.current.override).toBeUndefined();
  });

  test('a synced default of off is kept for the next cold start', async () => {
    const stored = serializeRecord({
      isLocked: false,
      synced: { app_lock: false, app_lock_after_min: 5 },
    });
    const { lock } = setup({ stored });
    await lock.start();
    expect(lock.current.status).toBe('unlocked');
  });
});

test('a sign-in opens the app: whoever signed in is the owner', async () => {
  const { lock } = setup();
  await lock.start();
  expect(lock.current.status).toBe('locked');
  lock.signedIn();
  expect(lock.current.status).toBe('unlocked');
});

test('a failing store keeps the lock in memory', async () => {
  const lock = new LockController({
    store: {
      read: () => Promise.reject(new Error('x')),
      write: () => Promise.reject(new Error('x')),
    },
    authenticator: {
      isAvailable: () => Promise.resolve(true),
      authenticate: () => Promise.resolve('success'),
    },
  });
  await lock.start();
  expect(lock.current.status).toBe('locked');
  await lock.unlock(PROMPT);
  await expect(lock.flushed()).resolves.toBeUndefined();
  expect(lock.current.status).toBe('unlocked');
});

describe('hardening of the start', () => {
  /** A start whose read answers when the test says so, with the given availability check. */
  function pending(
    stored: string | null,
    isAvailable: jest.Mock<Promise<boolean>, []> = jest.fn(() => Promise.resolve(true)),
  ) {
    let answer: (value: string | null) => void = () => undefined;
    let now = Date.UTC(2026, 11, 29, 12);
    const writes: string[] = [];
    const lock = new LockController({
      store: {
        read: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
        write: (value) => {
          writes.push(value);
          return Promise.resolve();
        },
      },
      authenticator: { isAvailable, authenticate: () => Promise.resolve('cancelled') },
      now: () => now,
    });
    return {
      lock,
      writes,
      isAvailable,
      starting: lock.start(),
      answer: (value = stored) => {
        answer(value);
      },
      tick: (minutes: number) => {
        now += minutes * MIN;
      },
    };
  }
  const LOCKED = serializeRecord({ isLocked: true });
  /** Lets the promises of a recheck settle. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  test('an availability check that throws fails closed', async () => {
    const run = pending(
      LOCKED,
      jest.fn(() => Promise.reject(new Error('bridge'))),
    );
    run.answer();
    await run.starting;
    expect(run.lock.current).toMatchObject({ status: 'locked', isAvailable: true });
  });

  test('a passing "no screen lock" heals at the next resume, and the stored lock still holds', async () => {
    const isAvailable = jest.fn(() => Promise.resolve(false));
    const run = pending(LOCKED, isAvailable);
    run.answer();
    await run.starting;
    expect(run.lock.current).toMatchObject({ status: 'unlocked', isAvailable: false });
    expect(parseRecord(run.writes.at(-1))?.isLocked).toBe(true);
    isAvailable.mockResolvedValue(true);
    run.lock.resumed();
    await settle();
    expect(run.lock.current).toMatchObject({ status: 'locked', isAvailable: true });
  });

  test('a device that gains a screen lock counts the absence it had', async () => {
    const isAvailable = jest.fn(() => Promise.resolve(false));
    const run = pending(
      serializeRecord({ isLocked: false, backgroundAt: Date.UTC(2026, 11, 29, 12) }),
      isAvailable,
    );
    run.answer();
    await run.starting;
    run.lock.backgrounded();
    run.tick(10);
    isAvailable.mockResolvedValue(true);
    run.lock.resumed();
    await settle();
    expect(run.lock.current.status).toBe('locked');
  });

  test('a background during the read writes nothing over the stored lock', async () => {
    const run = pending(LOCKED);
    run.lock.backgrounded();
    run.lock.adoptSynced({ app_lock: true, app_lock_after_min: 15 });
    // Killed here: the store still holds the lock.
    expect(run.writes).toEqual([]);
    run.answer();
    await run.starting;
    expect(run.lock.current.status).toBe('locked');
    expect(parseRecord(run.writes.at(-1))?.isLocked).toBe(true);
  });

  test('the account default that sync brings during the read is kept', async () => {
    const run = pending(serializeRecord({ isLocked: false, override: 'off' }));
    run.lock.adoptSynced({ app_lock: true, app_lock_after_min: 15 });
    run.answer();
    await run.starting;
    expect(parseRecord(run.writes.at(-1))).toMatchObject({
      override: 'off',
      synced: { app_lock: true, app_lock_after_min: 15 },
    });
    await run.lock.choose(undefined, PROMPT);
    expect(run.lock.current.lock).toEqual({ isEnabled: true, afterMin: 15 });
  });

  test('a sign-in during the read opens the app', async () => {
    const run = pending(LOCKED);
    run.lock.signedIn();
    run.answer();
    await run.starting;
    expect(run.lock.current.status).toBe('unlocked');
  });
});
