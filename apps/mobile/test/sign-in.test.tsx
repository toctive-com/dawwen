// SPDX-License-Identifier: AGPL-3.0-only
// The sign-in pages on a phone, with a fake server. The web flow against the real API is in e2e/sign-in.spec.ts.
import { getLocales } from 'expo-localization';
import { useLinkingURL } from 'expo-linking';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { items, SIGNED_IN } from './secure-store';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('expo-linking', () => ({
  ...jest.requireActual<object>('expo-linking'),
  useLinkingURL: jest.fn(() => null),
}));

const TOKEN = 't'.repeat(43);
const SESSION = {
  access_token: 'access',
  expires_in: 600,
  refresh_token: 'n'.repeat(43),
  device_id: SIGNED_IN.deviceId,
  user_id: SIGNED_IN.userId,
  tenant_id: SIGNED_IN.tenantId,
};

interface Call {
  path: string;
  body: Record<string, unknown>;
}

/** A server that answers each path with the next of its answers. */
function serve(answers: Record<string, Response[]>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const path = new URL(request.url).pathname;
    calls.push({ path, body: (await request.clone().json()) as Record<string, unknown> });
    const answer = answers[path]?.shift();
    if (!answer) throw new TypeError('Network request failed');
    return answer;
  });
  return calls;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const refused = (code: string, extra: object = {}) =>
  json({ type: 'about:blank', title: 'x', status: 401, code, ...extra }, 401);

function speak(tag: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
}

beforeEach(() => {
  items.clear();
  speak('ar-EG');
});

test.each([
  [
    'ar-EG',
    'تسجيل الدخول',
    'البريد الإلكتروني',
    'الكود (6 أرقام)',
    'rtl',
    ['يلزم عنوان', 'الكود 6 أرقام', 'الكود ده غلط'],
  ],
  [
    'en-US',
    'Sign in',
    'Email',
    '6-digit code',
    'ltr',
    ['Write a full email', 'The code has 6', 'This code is wrong'],
  ],
])(
  '[F0.4-AC7] in %s the code that the email brought signs in on the device that asked',
  async (
    tag,
    title,
    emailLabel,
    codeLabel,
    direction,
    [badEmail = '', shortCode = '', wrongCode = ''],
  ) => {
    speak(tag);
    const calls = serve({
      '/v1/auth/magic-link': [json({ nonce: 'q'.repeat(43) }, 202)],
      '/v1/auth/magic-link/verify': [refused('E_UNAUTHENTICATED'), json(SESSION)],
    });
    await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => {
      expect(screen).toHavePathname('/sign-in');
    });
    expect(screen.getByRole('heading', { name: title })).toBeOnTheScreen();
    expect(JSON.stringify(screen.toJSON())).toContain(`"direction":"${direction}"`);

    await fireEvent.changeText(screen.getByLabelText(emailLabel), 'not an address');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    expect(await screen.findByText(new RegExp(badEmail))).toBeOnTheScreen();
    expect(calls).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText(emailLabel), ' owner@example.com ');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    const code = await screen.findByLabelText(codeLabel);
    expect(calls[0]).toEqual({ path: '/v1/auth/magic-link', body: { email: 'owner@example.com' } });

    await fireEvent.changeText(code, '12345');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    expect(await screen.findByText(new RegExp(shortCode))).toBeOnTheScreen();
    expect(calls).toHaveLength(1);

    // An Egyptian keyboard types Arabic-Indic digits.
    await fireEvent.changeText(code, '١٢٣٤٥٦');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    await waitFor(() => {
      expect(calls).toHaveLength(2);
    });
    expect(calls[1]?.body).toMatchObject({ code: '123456' });
    expect(await screen.findByText(new RegExp(wrongCode))).toBeOnTheScreen();

    await fireEvent.changeText(code, '654321');
    await fireEvent.press(screen.getByTestId('sign-in-submit'));
    await waitFor(() => {
      expect(screen).toHavePathname('/today');
    });
    expect(calls[2]?.body).toMatchObject({
      email: 'owner@example.com',
      code: '654321',
      nonce: 'q'.repeat(43),
      device: { platform: 'ios', locale: tag.slice(0, 2) },
    });
    expect(JSON.parse(items.get('dawwen.session') ?? '')).toEqual({
      ...SIGNED_IN,
      refreshToken: 'n'.repeat(43),
    });
  },
);

test('another email forgets the request, and sending again says that the old code ended', async () => {
  serve({
    '/v1/auth/magic-link': [
      json({ nonce: 'q'.repeat(43) }, 202),
      json({ nonce: 'w'.repeat(43) }, 202),
    ],
  });
  speak('en-US');
  await renderRouter('./app', { initialUrl: '/sign-in' });
  await fireEvent.changeText(await screen.findByLabelText('Email'), 'owner@example.com');
  await fireEvent.press(screen.getByTestId('sign-in-send'));
  expect(await screen.findByText(/A link and a code went to/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('sign-in-resend'));
  expect(await screen.findByText(/The old ones no longer work/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId('sign-in-other-email'));
  expect(await screen.findByLabelText('Email')).toBeOnTheScreen();
});

test('a limit of the server is said in words', async () => {
  serve({
    '/v1/auth/magic-link': [
      json({ type: 'about:blank', title: 'x', status: 429, code: 'E_RATE_LIMITED' }, 429),
    ],
  });
  speak('en-US');
  await renderRouter('./app', { initialUrl: '/sign-in' });
  await fireEvent.changeText(await screen.findByLabelText('Email'), 'owner@example.com');
  await fireEvent.press(screen.getByTestId('sign-in-send'));
  expect(await screen.findByText(/Too many attempts/)).toBeOnTheScreen();
});

test('[F0.4-AC11] after a reused refresh token the sign-in page says that the files are saved', async () => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  items.set('dawwen.device', SIGNED_IN.deviceId);
  serve({ '/v1/auth/refresh': [refused('E_SESSION_REVOKED', { wipe: false })] });
  await renderRouter('./app', { initialUrl: '/' });
  expect(await screen.findByTestId('sign-in-reason')).toHaveTextContent(
    'لازم تسجيل الدخول تاني — الملفات اللي على الجهاز محفوظة.',
  );
  expect(screen).toHavePathname('/sign-in');
  expect(items.has('dawwen.session')).toBe(false);
  expect(items.get('dawwen.device')).toBe(SIGNED_IN.deviceId);
});

test('[F0.4-AC12] opening the link changes nothing; the tap signs in', async () => {
  jest.mocked(useLinkingURL).mockReturnValue(`https://dawwen.example.com/auth/verify#t=${TOKEN}`);
  const calls = serve({
    '/v1/auth/magic-link/verify': [refused('E_UNAUTHENTICATED'), json(SESSION)],
  });
  speak('en-US');
  await renderRouter('./app', { initialUrl: '/auth/verify' });
  const tap = await screen.findByTestId('verify-submit');
  expect(calls).toHaveLength(0);

  await fireEvent.press(tap);
  expect(await screen.findByTestId('verify-error')).toHaveTextContent(/used already/);
  expect(calls[0]?.body).toEqual({
    token: TOKEN,
    device: expect.objectContaining({ platform: 'ios', locale: 'en' }) as unknown,
  });

  await fireEvent.press(screen.getByTestId('verify-submit'));
  await waitFor(() => {
    expect(screen).toHavePathname('/today');
  });
});

test('a link without its token says how to get a new one', async () => {
  jest.mocked(useLinkingURL).mockReturnValue('https://dawwen.example.com/auth/verify');
  speak('en-US');
  await renderRouter('./app', { initialUrl: '/auth/verify' });
  expect(await screen.findByTestId('verify-error')).toHaveTextContent(/incomplete/);
  await fireEvent.press(screen.getByTestId('verify-to-sign-in'));
  await waitFor(() => {
    expect(screen).toHavePathname('/sign-in');
  });
});

test('signing out leads to the sign-in page', async () => {
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  serve({
    '/v1/auth/refresh': [json(SESSION)],
    '/v1/auth/logout': [new Response(null, { status: 204 })],
  });
  speak('en-US');
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await fireEvent.press(await screen.findByTestId('sign-out'));
  await waitFor(() => {
    expect(screen).toHavePathname('/sign-in');
  });
  expect(items.has('dawwen.session')).toBe(false);
});
