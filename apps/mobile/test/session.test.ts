// SPDX-License-Identifier: AGPL-3.0-only
// The sign-in state of a device, with a fake API and store (F0.4, 02-architecture §4.2).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RequestError } from '@dawwen/api-client';
import { type AuthApi, SessionManager, type SessionOptions } from '../src/auth/session';
import type {
  DeviceInput,
  PasskeyAssertion,
  PasskeyRequestOptions,
  Passkeys,
  SessionTokens,
  StoredSession,
  TokenStore,
} from '../src/auth/types';

const USER = '00000000-0000-4000-8000-000000000001';
const TENANT = '00000000-0000-4000-8000-000000000002';
const DEVICE = '00000000-0000-4000-8000-000000000003';
const OLD_DEVICE = '00000000-0000-4000-8000-000000000004';

const tokens = (n: number, refresh = true): SessionTokens => ({
  access_token: `access-${String(n)}`,
  expires_in: 600,
  device_id: DEVICE,
  user_id: USER,
  tenant_id: TENANT,
  ...(refresh ? { refresh_token: `refresh-${String(n)}` } : {}),
});

const REQUEST_OPTIONS: PasskeyRequestOptions = { challenge: 'c'.repeat(43), rpId: 'localhost' };
const ASSERTION: PasskeyAssertion = {
  id: 'cred',
  rawId: 'cred',
  type: 'public-key',
  clientExtensionResults: {},
  response: { authenticatorData: 'a', clientDataJSON: 'b', signature: 's', userHandle: 'u' },
};

function fakePasskeys(get: Passkeys['get'] = () => Promise.resolve(ASSERTION)): Passkeys {
  return {
    isSupported: () => true,
    create: () => Promise.reject(new Error('not used')),
    get: jest.fn(get),
  };
}

const revoked = (wipe: boolean) => new RequestError('E_SESSION_REVOKED', { status: 401, wipe });
const offline = () => new RequestError('E_UNAVAILABLE');

function memoryStore(session?: StoredSession) {
  const state: { session: StoredSession | undefined; deviceId: string | undefined } = {
    session,
    deviceId: session?.deviceId,
  };
  const store: TokenStore = {
    readSession: () => Promise.resolve(state.session),
    writeSession: (next) => {
      state.session = next;
      state.deviceId = next.deviceId;
      return Promise.resolve();
    },
    clearSession: () => {
      state.session = undefined;
      return Promise.resolve();
    },
    readDeviceId: () => Promise.resolve(state.deviceId),
  };
  return { store, state };
}

function fakeApi(): jest.Mocked<AuthApi> {
  return {
    requestLink: jest.fn().mockResolvedValue({ nonce: 'nonce-1' }),
    verify: jest.fn().mockResolvedValue(tokens(1)),
    passkeyOptions: jest.fn().mockResolvedValue(REQUEST_OPTIONS),
    passkeySignIn: jest.fn().mockResolvedValue(tokens(3)),
    refresh: jest.fn().mockResolvedValue(tokens(2)),
    logout: jest.fn().mockResolvedValue(undefined),
  };
}

const device = (locale: 'ar' | 'en'): DeviceInput => ({
  platform: 'ios',
  form_factor: 'phone',
  locale,
});

function setUp(stored?: StoredSession, options: Partial<SessionOptions> = {}) {
  const api = fakeApi();
  const { store, state } = memoryStore(stored);
  const clock = { now: 0 };
  const onWipe = jest.fn().mockResolvedValue(undefined);
  const manager = new SessionManager({
    api,
    store,
    device,
    now: () => clock.now,
    onWipe,
    ...options,
  });
  const states: string[] = [];
  manager.subscribe((next) => states.push(next.status));
  return { api, state, clock, onWipe, manager, states };
}

const signedIn: StoredSession = {
  userId: USER,
  tenantId: TENANT,
  deviceId: DEVICE,
  refreshToken: 'refresh-0',
};

test('[F0.4-AC1] a device offline for 10 days stays signed in and refreshes when it is back', async () => {
  const { api, state, clock, manager, states } = setUp(signedIn);
  api.refresh.mockRejectedValueOnce(offline());
  await manager.start();
  // No sign-in screen at any moment: the stored session is enough.
  expect(states).toEqual(['signed_in', 'signed_in']);
  expect(manager.current).toMatchObject({ status: 'signed_in', isOffline: true, userId: USER });
  expect(state.session).toEqual(signedIn);

  clock.now += 10 * 86_400_000;
  await expect(manager.accessToken()).resolves.toBe('access-2');
  expect(api.refresh).toHaveBeenLastCalledWith('refresh-0');
  expect(manager.current).toMatchObject({ status: 'signed_in', isOffline: false });
  expect(state.session?.refreshToken).toBe('refresh-2');
});

test.each([
  ['a server error', new RequestError('E_INTERNAL', { status: 500 })],
  ['a limit', new RequestError('E_RATE_LIMITED', { status: 429 })],
  ['the sign-in page of a public network', new RequestError('E_UNAVAILABLE', { status: 200 })],
])('%s while refreshing keeps the session', async (_name, error) => {
  const { api, state, manager, onWipe } = setUp(signedIn);
  api.refresh.mockRejectedValue(error);
  await manager.start();
  expect(manager.current).toMatchObject({ status: 'signed_in', isOffline: true });
  expect(state.session).toEqual(signedIn);
  expect(onWipe).not.toHaveBeenCalled();
});

test('[F0.4-AC11] a reused refresh token (wipe: false) asks for a new sign-in and deletes nothing', async () => {
  const { api, state, manager, onWipe } = setUp(signedIn);
  api.refresh.mockRejectedValue(revoked(false));
  await manager.start();
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'revoked' });
  expect(onWipe).not.toHaveBeenCalled();
  expect(state.session).toBeUndefined();
  // The device keeps its row, so its queue uploads after the next sign-in as the same device.
  expect(state.deviceId).toBe(DEVICE);

  await manager.requestLink('owner@example.com');
  await manager.verifyCode('123456', 'ar');
  expect(api.verify).toHaveBeenLastCalledWith(
    expect.objectContaining({ device: { ...device('ar'), id: DEVICE } }),
  );
  expect(manager.current).toMatchObject({ status: 'signed_in', userId: USER });
});

test('[F0.4-AC11] only the server flag wipe: true reaches the wipe', async () => {
  const { api, manager, onWipe } = setUp(signedIn);
  api.refresh.mockRejectedValue(revoked(true));
  await manager.start();
  await manager.settled();
  expect(onWipe).toHaveBeenCalledTimes(1);
  expect(onWipe).toHaveBeenCalledWith({ userId: USER, tenantId: TENANT, deviceId: DEVICE });
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'removed' });
});

test('[F0.4-AC6] the session ends after the wipe, also when the wipe fails', async () => {
  const { api, manager, onWipe, state, states } = setUp(signedIn);
  onWipe.mockRejectedValue(new Error('disk'));
  api.refresh.mockRejectedValue(revoked(true));
  await manager.start();
  await manager.settled();
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'removed' });
  expect(state.session).toBeUndefined();
  // Signed in until the data is gone, so no screen reads a half-deleted database as signed out.
  expect(states).toEqual(['signed_in', 'signed_out']);
});

test('[F0.4-AC6] several routes refused at once wipe once', async () => {
  const { manager, onWipe } = setUp(signedIn);
  await manager.start();
  let finish: () => void = () => undefined;
  onWipe.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const first = manager.handleError(revoked(true));
  const second = manager.handleError(revoked(true));
  // Neither waits for the wipe, and no new token is given meanwhile.
  await Promise.all([first, second]);
  await expect(manager.accessToken()).rejects.toMatchObject({ code: 'E_UNAUTHENTICATED' });
  expect(manager.current.status).toBe('signed_in');
  finish();
  await manager.settled();
  expect(onWipe).toHaveBeenCalledTimes(1);
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'removed' });
});

test('[F0.4-AC6] a wipe that closes the sync stream does not wait for the stream, which waits for the refresh', async () => {
  const { api, manager, onWipe } = setUp(signedIn);
  api.refresh.mockRejectedValue(revoked(true));
  // PowerSync's stream asks for its credentials through the same refresh, and closing the database waits for the stream.
  let credentials: Promise<unknown> | undefined;
  manager.subscribe((state) => {
    if (state.status === 'signed_in' && !credentials) credentials = manager.accessToken();
  });
  onWipe.mockImplementation(async () => {
    await credentials?.catch(() => undefined);
  });
  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve('deadlock'), 2000));
  const ended = (async () => {
    await manager.start();
    await manager.settled();
    return 'ended';
  })();
  expect(await Promise.race([ended, timeout])).toBe('ended');
  expect(onWipe).toHaveBeenCalledTimes(1);
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'removed' });
});

test('an expired or unknown refresh token asks for a new sign-in and deletes nothing', async () => {
  const { api, manager, onWipe, state } = setUp(signedIn);
  api.refresh.mockRejectedValue(new RequestError('E_UNAUTHENTICATED', { status: 401 }));
  await manager.start();
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'expired' });
  expect(onWipe).not.toHaveBeenCalled();
  expect(state.deviceId).toBe(DEVICE);
});

test('a revoked session on any route ends it like a refresh', async () => {
  const { manager, onWipe } = setUp(signedIn);
  await manager.start();
  await manager.handleError(revoked(false));
  expect(manager.current).toEqual({ status: 'signed_out', reason: 'revoked' });
  expect(onWipe).not.toHaveBeenCalled();
});

test('E_UNAUTHENTICATED on a route makes the next request refresh first', async () => {
  const { api, manager } = setUp(signedIn);
  await manager.start();
  expect(api.refresh).toHaveBeenCalledTimes(1);
  await expect(manager.accessToken()).resolves.toBe('access-2');
  await manager.handleError(new RequestError('E_UNAUTHENTICATED', { status: 401 }));
  await manager.accessToken();
  expect(api.refresh).toHaveBeenCalledTimes(2);
  await manager.handleError(new Error('not from the API'));
  expect(manager.current.status).toBe('signed_in');
});

test('the access token is used until a minute before it expires, then refreshed once for all callers', async () => {
  const { api, clock, manager } = setUp(signedIn);
  await manager.start();
  clock.now += 538_000;
  await expect(manager.accessToken()).resolves.toBe('access-2');
  expect(api.refresh).toHaveBeenCalledTimes(1);

  clock.now += 2_000;
  api.refresh.mockResolvedValue(tokens(3));
  const [first, second] = await Promise.all([manager.accessToken(), manager.accessToken()]);
  expect([first, second]).toEqual(['access-3', 'access-3']);
  // Two refreshes with one token would end the session after 30 s.
  expect(api.refresh).toHaveBeenCalledTimes(2);
});

test('refreshes run one at a time through the lock of the browser', async () => {
  const exclusive = jest.fn((work: () => Promise<unknown>) => work());
  const { manager } = setUp(signedIn, { exclusive: exclusive as SessionOptions['exclusive'] });
  await manager.start();
  expect(exclusive).toHaveBeenCalledTimes(1);
});

test('a device without a stored session shows the sign-in page, and a signed-out one has no token', async () => {
  const { api, manager, states } = setUp();
  await manager.start();
  expect(states).toEqual(['signed_out']);
  expect(manager.current).toEqual({ status: 'signed_out' });
  await expect(manager.accessToken()).rejects.toMatchObject({ code: 'E_UNAUTHENTICATED' });
  expect(api.refresh).not.toHaveBeenCalled();
});

test('[F0.4-AC7] a code is sent with the email and nonce of its request, and the device id of an earlier sign-in', async () => {
  const { api, manager, state } = setUp();
  state.deviceId = OLD_DEVICE;
  await manager.start();
  await expect(manager.verifyCode('123456', 'en')).rejects.toMatchObject({
    code: 'E_UNAUTHENTICATED',
  });
  expect(api.verify).not.toHaveBeenCalled();

  await manager.requestLink('owner@example.com');
  expect(manager.pendingEmail).toBe('owner@example.com');
  await manager.verifyCode('123456', 'en');
  expect(api.verify).toHaveBeenCalledWith({
    email: 'owner@example.com',
    code: '123456',
    nonce: 'nonce-1',
    device: { ...device('en'), id: OLD_DEVICE },
  });
  expect(state.session).toEqual({ ...signedIn, refreshToken: 'refresh-1' });
  expect(manager.pendingEmail).toBeUndefined();
  await expect(manager.accessToken()).resolves.toBe('access-1');
});

test('[T0.4-05] a passkey signs in without an email, answering the challenge of the API from this device', async () => {
  const { api, manager, state } = setUp();
  state.deviceId = OLD_DEVICE;
  await manager.start();
  await manager.requestLink('owner@example.com');
  const passkeys = fakePasskeys();
  await manager.signInWithPasskey('ar', passkeys);
  expect(passkeys.get).toHaveBeenCalledWith(REQUEST_OPTIONS);
  expect(api.passkeySignIn).toHaveBeenCalledWith({
    credential: ASSERTION,
    device: { ...device('ar'), id: OLD_DEVICE },
  });
  expect(api.verify).not.toHaveBeenCalled();
  expect(state.session).toEqual({ ...signedIn, refreshToken: 'refresh-3' });
  expect(manager.current).toMatchObject({ status: 'signed_in', userId: USER });
  // The emailed code of the earlier request is no longer needed.
  expect(manager.pendingEmail).toBeUndefined();
  await expect(manager.accessToken()).resolves.toBe('access-3');
});

test('[T0.4-05] a cancelled or refused passkey leaves the device signed out and the emailed code usable', async () => {
  const { api, manager } = setUp();
  await manager.start();
  await manager.requestLink('owner@example.com');
  const cancel = Object.assign(new Error('The operation was cancelled'), {
    name: 'NotAllowedError',
  });
  await expect(
    manager.signInWithPasskey(
      'en',
      fakePasskeys(() => Promise.reject(cancel)),
    ),
  ).rejects.toBe(cancel);
  expect(api.passkeySignIn).not.toHaveBeenCalled();

  api.passkeySignIn.mockRejectedValueOnce(new RequestError('E_UNAUTHENTICATED', { status: 401 }));
  await expect(manager.signInWithPasskey('en', fakePasskeys())).rejects.toMatchObject({
    code: 'E_UNAUTHENTICATED',
  });
  expect(manager.current.status).toBe('signed_out');
  expect(manager.pendingEmail).toBe('owner@example.com');
});

test('a wrong code keeps the request, so the next code can be tried', async () => {
  const { api, manager } = setUp();
  await manager.start();
  await manager.requestLink('owner@example.com');
  api.verify.mockRejectedValueOnce(new RequestError('E_UNAUTHENTICATED', { status: 401 }));
  await expect(manager.verifyCode('000000', 'ar')).rejects.toMatchObject({
    code: 'E_UNAUTHENTICATED',
  });
  expect(manager.current.status).toBe('signed_out');
  expect(manager.pendingEmail).toBe('owner@example.com');
  manager.forgetRequest();
  expect(manager.pendingEmail).toBeUndefined();
});

test('[F0.4-AC12] the link carries the nonce on the device that asked, and none on another', async () => {
  const here = setUp();
  await here.manager.start();
  await here.manager.requestLink('owner@example.com');
  await here.manager.verifyLink('t'.repeat(43), 'ar');
  expect(here.api.verify).toHaveBeenCalledWith({
    token: 't'.repeat(43),
    nonce: 'nonce-1',
    device: device('ar'),
  });

  const elsewhere = setUp();
  await elsewhere.manager.start();
  await elsewhere.manager.verifyLink('t'.repeat(43), 'en');
  expect(elsewhere.api.verify).toHaveBeenCalledWith({
    token: 't'.repeat(43),
    nonce: undefined,
    device: device('en'),
  });
});

test('the web app keeps no refresh token: the API has it in a cookie', async () => {
  const { api, manager, state } = setUp();
  api.verify.mockResolvedValue(tokens(1, false));
  await manager.start();
  await manager.verifyLink('t'.repeat(43), 'en');
  expect(state.session).toEqual({ userId: USER, tenantId: TENANT, deviceId: DEVICE });
  api.refresh.mockResolvedValue(tokens(2, false));
  await manager.handleError(new RequestError('E_UNAUTHENTICATED', { status: 401 }));
  await manager.accessToken();
  expect(api.refresh).toHaveBeenLastCalledWith(undefined);
});

test('signing out ends the session on the server, and here even offline', async () => {
  const { api, manager, state } = setUp(signedIn);
  await manager.start();
  api.logout.mockRejectedValue(offline());
  await manager.signOut();
  expect(api.logout).toHaveBeenCalledWith('refresh-2');
  expect(manager.current).toEqual({ status: 'signed_out' });
  expect(state.session).toBeUndefined();
  expect(state.deviceId).toBe(DEVICE);
});

test('a store that cannot be read means signing in again', async () => {
  const { manager } = setUp(undefined, {
    store: {
      readSession: () => Promise.reject(new Error('locked')),
      writeSession: () => Promise.resolve(),
      clearSession: () => Promise.resolve(),
      readDeviceId: () => Promise.reject(new Error('locked')),
    },
  });
  await manager.start();
  expect(manager.current).toEqual({ status: 'signed_out' });
});

test('[F0.4-AC11] the app only reads wipe from the answer of the server, and never sets it (static check)', () => {
  const root = resolve(__dirname, '..');
  const files = ['app', 'src'].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => join(root, folder, name)),
  );
  const uses = files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      // Comments may name the flag.
      .filter((line) => /\bwipe\b/.test(line) && !/^\s*(\/\/|\/?\*)/.test(line))
      .map((line) => line.trim()),
  );
  expect(uses.length).toBeGreaterThan(0);
  for (const line of uses) expect(line).toMatch(/\b(error|refused)\.details\.wipe\b/);
  expect(uses.join('\n')).not.toMatch(/wipe\s*[:=](?!=)/);
});
