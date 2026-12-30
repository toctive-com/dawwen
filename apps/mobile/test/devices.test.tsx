// SPDX-License-Identifier: AGPL-3.0-only
// The devices of Settings → Account & devices (F0.4, T0.4-09) with a fake server: the list, this device marked, the owner
// revoke, and this device being revoked elsewhere (the remote wipe). The real API is in e2e/devices.spec.ts.
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { directories, files } from './file-system';
import { items, SIGNED_IN } from './secure-store';

jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));

const SESSION = {
  access_token: 'access',
  expires_in: 600,
  refresh_token: 'n'.repeat(43),
  device_id: SIGNED_IN.deviceId,
  user_id: SIGNED_IN.userId,
  tenant_id: SIGNED_IN.tenantId,
};
const LOST = '00000000-0000-4000-8000-0000000000bb';
const WATCH = '00000000-0000-4000-8000-0000000000cc';

const device = (overrides: object) => ({
  platform: 'ios',
  form_factor: 'phone',
  app_version: '1.4',
  scope: 'full',
  capture_kind: null,
  last_seen_at: '2026-12-20T08:00:00.000Z',
  created_at: '2026-12-01T10:00:00.000Z',
  restricted_until: null,
  is_current: false,
  signed_in: true,
  ...overrides,
});
const THIS = device({
  id: SIGNED_IN.deviceId,
  platform: 'web',
  form_factor: 'web',
  is_current: true,
  last_seen_at: '2026-12-19T08:00:00.000Z',
});
const PHONE = device({ id: LOST, platform: 'android' });
const WATCH_CREDENTIAL = device({
  id: WATCH,
  platform: 'watchos',
  form_factor: 'watch',
  scope: 'capture',
  capture_kind: 'watch',
  app_version: null,
  last_seen_at: null,
});

interface Call {
  route: string;
}

/** A server that answers each `METHOD path` with the next of its answers. */
function serve(answers: Record<string, Response[]>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn((input: RequestInfo | URL) => {
    const request = input as Request;
    const route = `${request.method} ${new URL(request.url).pathname}`;
    calls.push({ route });
    const answer = answers[route]?.shift();
    return answer
      ? Promise.resolve(answer)
      : Promise.reject(new TypeError('Network request failed'));
  });
  return calls;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const empty = () => new Response(null, { status: 204 });
const problem = (status: number, code: string, extra: object = {}) =>
  json({ type: 'about:blank', title: 'x', status, code, ...extra }, status);

function speak(tag: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
}

beforeEach(() => {
  items.clear();
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  items.set('dawwen.device', SIGNED_IN.deviceId);
  files.clear();
  directories.clear();
  speak('en-US');
});

test('[T0.4-09] lists the devices with this one first and marked, and names each kind', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [json({ devices: [PHONE, THIS, WATCH_CREDENTIAL] })],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  const current = await screen.findByTestId('device-current');
  expect(current).toHaveTextContent(/Web browser.*Last active.*version 1\.4.*This device/);
  expect(within(current).queryByRole('button')).toBeNull();
  const others = screen.getAllByTestId('device');
  expect(others).toHaveLength(2);
  expect(others[0]).toHaveTextContent(/Android phone.*version 1\.4/);
  expect(others[1]).toHaveTextContent(/Apple Watch.*Not used yet/);
  expect(screen.queryByTestId('devices-empty')).toBeNull();
});

test('[F0.4-AC6] the owner removes a lost phone after confirming, and the list no longer has it', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [json({ devices: [THIS, PHONE] }), json({ devices: [THIS] })],
    [`DELETE /v1/devices/${LOST}`]: [empty()],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await fireEvent.press(await screen.findByTestId(`device-revoke-${LOST}`));
  expect(await screen.findByText('Remove Android phone?')).toBeOnTheScreen();
  expect(screen.getByText(/recordings that have not uploaded yet/)).toBeOnTheScreen();

  // Keeping it changes nothing.
  await fireEvent.press(screen.getByTestId('device-revoke-cancel'));
  expect(calls.some(({ route }) => route.startsWith('DELETE'))).toBe(false);

  await fireEvent.press(screen.getByTestId(`device-revoke-${LOST}`));
  await fireEvent.press(await screen.findByTestId('device-revoke-confirm'));
  expect(await screen.findByText('Device removed')).toBeOnTheScreen();
  expect(await screen.findByTestId('devices-empty')).toHaveTextContent(
    'No other device is signed in.',
  );
  expect(screen.queryByTestId(`device-revoke-${LOST}`)).toBeNull();
  expect(calls.map(({ route }) => route)).toContain(`DELETE /v1/devices/${LOST}`);
});

test('[F0.4-AC6] a signed-out device that may still hold data is marked, and can still be removed', async () => {
  const stolen = device({ id: LOST, platform: 'android', signed_in: false });
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [json({ devices: [THIS, stolen] }), json({ devices: [THIS] })],
    [`DELETE /v1/devices/${LOST}`]: [empty()],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  const row = await screen.findByTestId('device');
  expect(row).toHaveTextContent(/Android phone.*Signed out/);
  expect(screen.getByTestId('device-current')).not.toHaveTextContent(/Signed out/);
  await fireEvent.press(screen.getByTestId(`device-revoke-${LOST}`));
  await fireEvent.press(await screen.findByTestId('device-revoke-confirm'));
  expect(await screen.findByText('Device removed')).toBeOnTheScreen();
  expect(calls.map(({ route }) => route)).toContain(`DELETE /v1/devices/${LOST}`);
});

test('a refused revoke says why and keeps the list', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [json({ devices: [THIS, PHONE] })],
    [`DELETE /v1/devices/${LOST}`]: [problem(404, 'E_NOT_FOUND')],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await fireEvent.press(await screen.findByTestId(`device-revoke-${LOST}`));
  await fireEvent.press(await screen.findByTestId('device-revoke-confirm'));
  expect(await screen.findByTestId('devices-error')).toBeOnTheScreen();
  expect(screen.getByTestId(`device-revoke-${LOST}`)).toBeOnTheScreen();
});

test('[F0.4-AC6] this device revoked elsewhere: the next answer erases its files and shows why on the sign-in page', async () => {
  files.set('captures/0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b.m4a', new Uint8Array([1]));
  directories.add('captures/');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [problem(401, 'E_SESSION_REVOKED', { wipe: true })],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await waitFor(() => {
    expect(screen).toHavePathname('/sign-in');
  });
  expect(await screen.findByTestId('sign-in-reason')).toHaveTextContent(
    'This device was removed from the account.',
  );
  expect([...files.keys()].filter((name) => name.startsWith('captures/'))).toEqual([]);
  expect(items.has('dawwen.session')).toBe(false);
});

test('[F0.4-AC11] a reused refresh token (wipe: false) keeps the files and asks to sign in again', async () => {
  files.set('captures/0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b.m4a', new Uint8Array([1]));
  directories.add('captures/');
  serve({ 'POST /v1/auth/refresh': [problem(401, 'E_SESSION_REVOKED', { wipe: false })] });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  await waitFor(() => {
    expect(screen).toHavePathname('/sign-in');
  });
  expect(await screen.findByTestId('sign-in-reason')).toHaveTextContent(/files are saved|saved/);
  expect(files.has('captures/0190a5b2-7c3d-7e4f-8a1b-2c3d4e5f6a7b.m4a')).toBe(true);
});

test('Arabic names the devices in Arabic', async () => {
  speak('ar-EG');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/devices': [json({ devices: [THIS, PHONE] })],
  });
  await renderRouter('./app', { initialUrl: '/settings/account' });
  expect(await screen.findByTestId('device-current')).toHaveTextContent(/متصفح ويب.*الجهاز ده/);
  expect(screen.getByTestId('device')).toHaveTextContent(/موبايل أندرويد/);
});
