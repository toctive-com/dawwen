// SPDX-License-Identifier: AGPL-3.0-only
// Opening a database takes a moment in a browser (T0.5-13 chooses its storage first): the session can change meanwhile.
import type { SessionManager, SessionState } from '../src/auth/session';
import { retryDelay, SyncSlot } from '../src/sync/provider';
import type { Sync } from '../src/sync/start';

function fakeSession(first: SessionState) {
  let state = first;
  const listeners = new Set<(state: SessionState) => void>();
  return {
    manager: {
      get current() {
        return state;
      },
      subscribe: (listener: (state: SessionState) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as SessionManager,
    become(next: SessionState) {
      state = next;
      for (const listener of listeners) listener(next);
    },
  };
}

const signedIn = (userId: string) =>
  ({ status: 'signed_in', userId, tenantId: 't', deviceId: 'd', isOffline: false }) as SessionState;

/** A sync, and the functions of its client for the assertions. */
function fakeSync() {
  const client = {
    connect: jest.fn(() => Promise.resolve()),
    replayRejected: jest.fn(() => Promise.resolve()),
    close: jest.fn(() => Promise.resolve()),
  };
  return { sync: { client, api: {} } as unknown as Sync, client };
}

/** A start that ends when the test says so. */
function deferred() {
  let finish: (sync: Sync) => void = () => undefined;
  const promise = new Promise<Sync>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

test('[T0.5-13] a sync that opens after a sign-out is closed, not shown', async () => {
  const session = fakeSession(signedIn('a'));
  const opening = deferred();
  const slot = new SyncSlot(() => opening.promise);
  const stop = slot.follow(session.manager);
  session.become({ status: 'signed_out' });
  const late = fakeSync();
  opening.finish(late.sync);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(slot.get()).toBeUndefined();
  expect(late.client.close).toHaveBeenCalled();
  expect(late.client.connect).not.toHaveBeenCalled();
  stop();
});

test('[T0.5-13] after a quick change of user only the last sync connects', async () => {
  const session = fakeSession(signedIn('a'));
  const first = deferred();
  const second = deferred();
  const starts = [first, second];
  const slot = new SyncSlot(
    () => starts.shift()?.promise ?? Promise.reject(new Error('no more starts')),
  );
  const stop = slot.follow(session.manager);
  session.become(signedIn('b'));
  const b = fakeSync();
  second.finish(b.sync);
  const a = fakeSync();
  first.finish(a.sync);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(slot.get()).toBe(b.sync);
  expect(b.client.connect).toHaveBeenCalled();
  expect(a.client.connect).not.toHaveBeenCalled();
  expect(a.client.close).toHaveBeenCalled();
  stop();
  expect(b.client.close).toHaveBeenCalled();
});

describe('a start that fails', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('[T0.5-07] waits longer after each failure, up to a minute', () => {
    expect([0, 1, 2, 3, 5, 6, 10].map(retryDelay)).toEqual([
      1000, 2000, 4000, 8000, 32_000, 60_000, 60_000,
    ]);
  });

  test('[T0.5-07] is tried again after its delay, and shows as failing until a start works', async () => {
    const session = fakeSession(signedIn('a'));
    const later = fakeSync();
    const start = jest
      .fn<Promise<Sync>, []>()
      .mockRejectedValueOnce(new Error('keystore unavailable'))
      .mockRejectedValueOnce(new Error('keystore unavailable'))
      .mockResolvedValue(later.sync);
    const slot = new SyncSlot(start);
    const changes = jest.fn();
    slot.subscribe(changes);
    const stop = slot.follow(session.manager);
    await jest.advanceTimersByTimeAsync(0);
    expect(slot.isFailing()).toBe(true);
    expect(changes).toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(999);
    expect(start).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(2);
    // The second failure waits 2 s.
    await jest.advanceTimersByTimeAsync(1999);
    expect(start).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(start).toHaveBeenCalledTimes(3);
    expect(slot.isFailing()).toBe(false);
    expect(slot.get()).toBe(later.sync);
    expect(later.client.connect).toHaveBeenCalled();
    stop();
  });

  test('[T0.5-07] retryNow (the app back in the foreground) does not wait, and a sign-out ends the tries', async () => {
    const session = fakeSession(signedIn('a'));
    const start = jest.fn<Promise<Sync>, []>().mockRejectedValue(new Error('keystore unavailable'));
    const slot = new SyncSlot(start);
    const stop = slot.follow(session.manager);
    await jest.advanceTimersByTimeAsync(0);
    slot.retryNow();
    expect(start).toHaveBeenCalledTimes(2);
    // While a try runs, another one waits for it.
    slot.retryNow();
    expect(start).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(0);
    session.become({ status: 'signed_out' });
    expect(slot.isFailing()).toBe(false);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(start).toHaveBeenCalledTimes(2);
    // Nothing to try when nothing failed.
    slot.retryNow();
    expect(start).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('the remote wipe (F0.4 AC 6)', () => {
  /** A sync whose calls land in one list, to check their order. */
  function trackedSync(calls: string[]) {
    const client = {
      connect: jest.fn(() => Promise.resolve()),
      replayRejected: jest.fn(() => Promise.resolve()),
      close: jest.fn(() => {
        calls.push('close');
        return Promise.resolve();
      }),
      db: {
        disconnectAndClear: jest.fn(() => {
          calls.push('clear');
          return Promise.resolve();
        }),
      },
    };
    return { sync: { client, api: {} } as unknown as Sync, client };
  }

  test('[F0.4-AC6] empties the open database, closes it, then deletes its file', async () => {
    const calls: string[] = [];
    const session = fakeSession(signedIn('a'));
    const open = trackedSync(calls);
    const deleteFile = jest.fn((user: string) => {
      calls.push(`delete ${user}`);
      return Promise.resolve();
    });
    const slot = new SyncSlot(() => Promise.resolve(open.sync), deleteFile);
    const stop = slot.follow(session.manager);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(slot.get()).toBe(open.sync);

    await slot.erase('a');
    expect(calls).toEqual(['clear', 'close', 'delete a']);
    expect(slot.get()).toBeUndefined();
    // The sign-out that follows closes nothing twice and starts nothing.
    session.become({ status: 'signed_out' });
    expect(open.client.close).toHaveBeenCalledTimes(1);
    stop();
  });

  test('a database still opening is closed before its file is deleted', async () => {
    const calls: string[] = [];
    const session = fakeSession(signedIn('a'));
    const opening = deferred();
    const deleteFile = jest.fn(() => {
      calls.push('delete');
      return Promise.resolve();
    });
    const slot = new SyncSlot(() => opening.promise, deleteFile);
    const stop = slot.follow(session.manager);
    const erasing = slot.erase('a');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(deleteFile).not.toHaveBeenCalled();
    const late = trackedSync(calls);
    opening.finish(late.sync);
    await erasing;
    expect(calls).toEqual(['close', 'delete']);
    expect(late.client.connect).not.toHaveBeenCalled();
    stop();
  });

  test('[F0.4-AC11] a reused refresh token (wipe: false) closes the database without emptying it, and the same user reopens it', async () => {
    const calls: string[] = [];
    const session = fakeSession(signedIn('a'));
    const first = trackedSync(calls);
    const second = trackedSync(calls);
    const syncs = [first.sync, second.sync];
    const start = jest.fn((_who: { userId: string }) => Promise.resolve(syncs.shift() as Sync));
    const deleteFile = jest.fn(() => Promise.resolve());
    const slot = new SyncSlot(start, deleteFile);
    const stop = slot.follow(session.manager);
    await new Promise((resolve) => setTimeout(resolve, 0));

    session.become({ status: 'signed_out', reason: 'revoked' });
    session.become(signedIn('a'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // The queue of the first database is in the file that the second start opens: it uploads once connected.
    expect(calls).toEqual(['close']);
    expect(deleteFile).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(2);
    expect(start.mock.calls.map(([who]) => who.userId)).toEqual(['a', 'a']);
    expect(second.client.connect).toHaveBeenCalled();
    expect(second.client.replayRejected).toHaveBeenCalled();
    stop();
  });

  test('a start that failed leaves only the file to delete', async () => {
    const session = fakeSession(signedIn('a'));
    const deleteFile = jest.fn(() => Promise.resolve());
    const slot = new SyncSlot(() => Promise.reject(new Error('keystore unavailable')), deleteFile);
    const stop = slot.follow(session.manager);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await slot.erase('a');
    expect(deleteFile).toHaveBeenCalledWith('a');
    expect(slot.isFailing()).toBe(false);
    stop();
  });
});
