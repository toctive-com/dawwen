// SPDX-License-Identifier: AGPL-3.0-only
// The passkeys screen and the passkey sign-in, with a fake server and a fake mockAuthenticator. The browser's real WebAuthn
// against the real API is in e2e/passkeys.spec.ts.
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import type { Passkeys } from '../src/auth/types';
import { items, SIGNED_IN } from './secure-store';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const mockAuthenticator = {
  isSupported: jest.fn(() => true),
  create: jest.fn<ReturnType<Passkeys['create']>, Parameters<Passkeys['create']>>(),
  get: jest.fn<ReturnType<Passkeys['get']>, Parameters<Passkeys['get']>>(),
};
jest.mock('../src/auth/passkey', () => ({ passkeys: mockAuthenticator }));

const SESSION = {
  access_token: 'access',
  expires_in: 600,
  refresh_token: 'n'.repeat(43),
  device_id: SIGNED_IN.deviceId,
  user_id: SIGNED_IN.userId,
  tenant_id: SIGNED_IN.tenantId,
};
const PASSKEY_ID = '00000000-0000-4000-8000-0000000000aa';
const PASSKEY = {
  id: PASSKEY_ID,
  name: null,
  created_at: '2026-12-20T10:00:00.000Z',
  last_used_at: null,
};
const CREATION = {
  challenge: 'c'.repeat(43),
  rp: { id: 'localhost', name: 'Dawwen' },
  user: { id: 'u'.repeat(22), name: 'owner@example.com', displayName: 'owner@example.com' },
  pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
};
const REQUEST = { challenge: 'd'.repeat(43), rpId: 'localhost' };
const REGISTRATION = {
  id: 'cred',
  rawId: 'cred',
  type: 'public-key' as const,
  clientExtensionResults: {},
  response: { attestationObject: 'o', clientDataJSON: 'j' },
};
const ASSERTION = {
  id: 'cred',
  rawId: 'cred',
  type: 'public-key' as const,
  clientExtensionResults: {},
  response: { authenticatorData: 'a', clientDataJSON: 'j', signature: 's', userHandle: 'u' },
};
const PROOF = { level: 2, expires_at: '2026-12-20T10:05:00.000Z' };

interface Call {
  route: string;
  body: unknown;
}

/** A server that answers each `METHOD path` with the next of its answers. */
function serve(answers: Record<string, Response[]>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const route = `${request.method} ${new URL(request.url).pathname}`;
    const text = await request.clone().text();
    calls.push({ route, body: text ? (JSON.parse(text) as unknown) : undefined });
    const answer = answers[route]?.shift();
    if (!answer) throw new TypeError('Network request failed');
    return answer;
  });
  return calls;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const empty = () => new Response(null, { status: 204 });
const problem = (status: number, code: string, extra: object = {}) =>
  json({ type: 'about:blank', title: 'x', status, code, ...extra }, status);
const stepUp = (level: number, methods: string[]) =>
  problem(403, 'E_STEP_UP_REQUIRED', { step_up: { level, methods } });
const cancelled = () => Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });

function speak(tag: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
}

beforeEach(() => {
  items.clear();
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  items.set('dawwen.device', SIGNED_IN.deviceId);
  mockAuthenticator.isSupported.mockReturnValue(true);
  mockAuthenticator.create.mockReset();
  mockAuthenticator.get.mockReset();
  speak('en-US');
});

test('[F0.4-AC13] the first passkey is added after the emailed code and a new tap, and removing it needs a passkey (Level 2)', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/auth/passkeys': [
      json({ passkeys: [] }),
      json({ passkeys: [PASSKEY] }),
      json({ passkeys: [] }),
    ],
    'POST /v1/auth/passkey/register/options': [stepUp(1, ['email_code']), json(CREATION)],
    'POST /v1/auth/step-up/email': [empty()],
    'POST /v1/auth/step-up/email/verify': [
      problem(400, 'E_INVALID_REQUEST', { fields: ['code'] }),
      json({ ...PROOF, level: 1 }),
    ],
    'POST /v1/auth/passkey/register/verify': [json(PASSKEY)],
    [`DELETE /v1/auth/passkeys/${PASSKEY_ID}`]: [stepUp(2, ['passkey']), empty()],
    'POST /v1/auth/step-up/passkey/options': [json(REQUEST)],
    'POST /v1/auth/step-up/passkey/verify': [json(PROOF)],
  });
  mockAuthenticator.create.mockResolvedValue(REGISTRATION);
  mockAuthenticator.get.mockResolvedValue(ASSERTION);
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await fireEvent.press(await screen.findByTestId('open-passkeys'));
  await waitFor(() => {
    expect(screen).toHavePathname('/passkeys');
  });
  expect(await screen.findByTestId('passkeys-empty')).toHaveTextContent('No passkey yet.');

  // Level 1 for the first passkey: this device offers the emailed code.
  await fireEvent.press(screen.getByTestId('passkeys-add'));
  expect(await screen.findByText('Confirm it is you')).toBeOnTheScreen();
  expect(screen.queryByTestId('step-up-passkey')).toBeNull();
  await fireEvent.press(screen.getByTestId('step-up-send-code'));
  const code = await screen.findByLabelText('Code from the email');
  await fireEvent.changeText(code, '12');
  await fireEvent.press(screen.getByTestId('step-up-submit'));
  expect(await screen.findByText(/The code has 6/)).toBeOnTheScreen();
  await fireEvent.changeText(code, '111111');
  await fireEvent.press(screen.getByTestId('step-up-submit'));
  expect(await screen.findByText(/This code is wrong/)).toBeOnTheScreen();
  await fireEvent.changeText(code, '٢٢٢٢٢٢');
  await fireEvent.press(screen.getByTestId('step-up-submit'));

  // Proved: the options are fetched, and the next tap calls WebAuthn without waiting for the network (Safari).
  expect(await screen.findByTestId('passkeys-confirmed')).toHaveTextContent(/Confirmed/);
  expect(mockAuthenticator.create).not.toHaveBeenCalled();
  const optionCalls = calls.filter((call) => call.route.endsWith('/register/options')).length;
  await fireEvent.press(screen.getByTestId('passkeys-add'));
  expect(await screen.findByText('Passkey added ✓')).toBeOnTheScreen();
  expect(calls.filter((call) => call.route.endsWith('/register/options'))).toHaveLength(
    optionCalls,
  );
  expect(screen.queryByTestId('passkeys-confirmed')).toBeNull();
  expect(await screen.findByTestId('passkey')).toHaveTextContent(
    /Passkey.*Added December 20, 2026/,
  );
  expect(mockAuthenticator.create).toHaveBeenCalledWith(CREATION);
  expect(calls.find((call) => call.route.endsWith('/email/verify'))?.body).toEqual({
    code: '111111',
  });
  expect(calls.filter((call) => call.route.endsWith('/email/verify')).at(-1)?.body).toEqual({
    code: '222222',
  });
  expect(calls.find((call) => call.route.endsWith('/register/verify'))?.body).toEqual({
    credential: REGISTRATION,
  });

  // Level 2: no emailed code, the passkey itself.
  await fireEvent.press(screen.getByTestId(`passkey-remove-${PASSKEY_ID}`));
  expect(await screen.findByTestId('step-up-passkey')).toBeOnTheScreen();
  expect(screen.queryByTestId('step-up-send-code')).toBeNull();
  await fireEvent.press(screen.getByTestId('step-up-passkey'));
  expect(await screen.findByText('Passkey removed')).toBeOnTheScreen();
  expect(await screen.findByTestId('passkeys-empty')).toBeOnTheScreen();
  expect(mockAuthenticator.get).toHaveBeenCalledWith(REQUEST);
  expect(calls.find((call) => call.route.endsWith('/step-up/passkey/verify'))?.body).toEqual({
    credential: ASSERTION,
  });
  expect(calls.filter((call) => call.route.startsWith('DELETE'))).toHaveLength(2);
});

test('[F0.4-AC13] a Level 2 change that this device cannot prove says so, and going back changes nothing', async () => {
  speak('ar-EG');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/auth/passkeys': [json({ passkeys: [PASSKEY] })],
    [`DELETE /v1/auth/passkeys/${PASSKEY_ID}`]: [stepUp(2, ['passkey'])],
  });
  // A passkey on the account, but not one this app can use.
  mockAuthenticator.isSupported.mockReturnValue(false);
  await renderRouter('./app', { initialUrl: '/passkeys' });
  expect(await screen.findByTestId('passkeys-unsupported')).toHaveTextContent(
    'المتصفح أو التطبيق ده مش بيدعم مفاتيح المرور لسه.',
  );
  expect(screen.queryByTestId('passkeys-add')).toBeNull();
  await fireEvent.press(await screen.findByTestId(`passkey-remove-${PASSKEY_ID}`));
  expect(await screen.findByTestId('step-up-unavailable')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('step-up-cancel'));
  expect(await screen.findByTestId('passkey')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('passkeys-back'));
  await waitFor(() => {
    expect(screen).toHavePathname('/today');
  });
});

test('a cancelled passkey prompt changes nothing and says so; a refused passkey asks to try again', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/auth/passkeys': [json({ passkeys: [PASSKEY] })],
    'POST /v1/auth/passkey/register/options': [stepUp(2, ['passkey', 'email_code'])],
    'POST /v1/auth/step-up/passkey/options': [json(REQUEST), json(REQUEST)],
    'POST /v1/auth/step-up/passkey/verify': [
      problem(400, 'E_INVALID_REQUEST', { fields: ['credential'] }),
    ],
  });
  mockAuthenticator.get.mockRejectedValueOnce(cancelled()).mockResolvedValueOnce(ASSERTION);
  await renderRouter('./app', { initialUrl: '/passkeys' });
  await fireEvent.press(await screen.findByTestId('passkeys-add'));
  // Both ways, the passkey first.
  expect(await screen.findByTestId('step-up-send-code')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('step-up-passkey'));
  expect(await screen.findByTestId('step-up-error')).toHaveTextContent(
    'Cancelled. Nothing was changed.',
  );
  await fireEvent.press(screen.getByTestId('step-up-passkey'));
  expect(await screen.findByTestId('step-up-error')).toHaveTextContent(
    'The passkey was not accepted. Try again.',
  );
  expect(mockAuthenticator.create).not.toHaveBeenCalled();
});

test('a list that cannot load says why', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/auth/passkeys': [problem(500, 'E_INTERNAL')],
  });
  await renderRouter('./app', { initialUrl: '/passkeys' });
  expect(await screen.findByTestId('passkeys-error')).toHaveTextContent(/./);
  expect(screen.queryByTestId('passkeys-empty')).toBeNull();
});

test('[T0.4-05] a passkey signs in from the sign-in page without an email', async () => {
  items.delete('dawwen.session');
  const calls = serve({
    'POST /v1/auth/passkey/authenticate/options': [json(REQUEST), json(REQUEST), json(REQUEST)],
    'POST /v1/auth/passkey/authenticate/verify': [problem(401, 'E_UNAUTHENTICATED'), json(SESSION)],
  });
  mockAuthenticator.get
    .mockRejectedValueOnce(cancelled())
    .mockResolvedValueOnce(ASSERTION)
    .mockResolvedValueOnce(ASSERTION);
  await renderRouter('./app', { initialUrl: '/sign-in' });
  await fireEvent.press(await screen.findByTestId('sign-in-passkey'));
  expect(await screen.findByText('Signing in with a passkey was cancelled.')).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('sign-in-passkey'));
  expect(await screen.findByText(/That passkey did not work/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('sign-in-passkey'));
  await waitFor(() => {
    expect(screen).toHavePathname('/today');
  });
  expect(calls.at(-1)?.body).toEqual({
    credential: ASSERTION,
    device: expect.objectContaining({ platform: 'ios', id: SIGNED_IN.deviceId }) as unknown,
  });
  expect(JSON.parse(items.get('dawwen.session') ?? '')).toEqual({
    ...SIGNED_IN,
    refreshToken: 'n'.repeat(43),
  });
});

test('a device without passkeys offers only the emailed code', async () => {
  items.delete('dawwen.session');
  mockAuthenticator.isSupported.mockReturnValue(false);
  await renderRouter('./app', { initialUrl: '/sign-in' });
  expect(await screen.findByTestId('sign-in-send')).toBeOnTheScreen();
  expect(screen.queryByTestId('sign-in-passkey')).toBeNull();
});
