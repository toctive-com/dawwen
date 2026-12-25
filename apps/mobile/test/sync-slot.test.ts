// SPDX-License-Identifier: AGPL-3.0-only
// Opening a database takes a moment in a browser (T0.5-13 chooses its storage first): the session can change meanwhile.
import type { SessionManager, SessionState } from '../src/auth/session';
import { SyncSlot } from '../src/sync/provider';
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
