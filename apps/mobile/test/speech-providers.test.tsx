// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models → speech providers (F0.9, T0.9-09) with a fake server: the switches, the write-only key, the
// region of Azure and the connection test. The real API is in e2e/speech-providers.spec.ts.
import { getLocales } from 'expo-localization';
import { fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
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
/** Made up. */
const KEY = ['fake', 'speech', 'key', 'for', 'the', 'app'].join('-');

const provider = (id: 'elevenlabs' | 'azure' | 'google' | 'soniox', overrides: object = {}) => ({
  provider: id,
  enabled: false,
  needs_region: id === 'azure',
  region: null,
  key: { set: false, set_at: null },
  usable: false,
  ...overrides,
});
const LIST = {
  can_store_keys: true,
  providers: [provider('elevenlabs'), provider('azure'), provider('google'), provider('soniox')],
};
const SET = { set: true, set_at: '2026-12-20T08:00:00.000Z' };

interface Call {
  route: string;
  body: string;
}

/** A server that answers each `METHOD path` with the next of its answers. */
function serve(answers: Record<string, Response[]>): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const request = input as Request;
    const route = `${request.method} ${new URL(request.url).pathname}`;
    calls.push({ route, body: await request.clone().text() });
    const answer = answers[route]?.shift();
    if (!answer) throw new TypeError('Network request failed');
    return answer;
  });
  return calls;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const problem = (status: number, code: string) =>
  json({ type: 'about:blank', title: 'x', status, code }, status);

function speak(tag: string) {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: tag }] as unknown as ReturnType<typeof getLocales>);
}

beforeEach(() => {
  items.clear();
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  items.set('dawwen.device', SIGNED_IN.deviceId);
  speak('en-US');
});

const open = () => renderRouter('./app', { initialUrl: '/settings/ai-models' });

test('[T0.9-09] every provider with its state, and the TTS cost rule (D-105)', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [
      json({
        ...LIST,
        providers: [
          provider('elevenlabs', { enabled: true, key: SET, usable: true }),
          provider('azure', { enabled: true, key: SET }),
          provider('google', { enabled: true }),
          provider('soniox'),
        ],
      }),
    ],
  });
  await open();
  expect(await screen.findByTestId('speech-elevenlabs')).toHaveTextContent(/ElevenLabs.*Ready/);
  expect(screen.getByTestId('speech-azure')).toHaveTextContent(/Azure Speech.*Needs a region/);
  expect(screen.getByTestId('speech-google')).toHaveTextContent(/Google Cloud speech.*Needs a key/);
  expect(screen.getByTestId('speech-soniox')).toHaveTextContent(/Soniox.*Off/);
  expect(screen.getByTestId('speech-cost-rule')).toHaveTextContent(/morning brief.*\$50 cap/);
  // A stored key: when, never what.
  expect(screen.getByTestId('speech-elevenlabs-key-state')).toHaveTextContent(/Key saved/);
  expect(screen.queryByTestId('speech-elevenlabs-key')).toBeNull();
  expect(screen.getByTestId('speech-google-key')).toBeOnTheScreen();
});

test('[F0.9] a pasted key is sent once and the field empties: it is never shown again', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [json(LIST)],
    'PUT /v1/ai/speech-providers/google/key': [json(provider('google', { key: SET }))],
  });
  await open();
  await fireEvent.changeText(await screen.findByTestId('speech-google-key'), `  ${KEY} `);
  await fireEvent.press(screen.getByTestId('speech-google-key-save'));
  expect(await screen.findByText('Key saved')).toBeOnTheScreen();
  const sent = calls.find(({ route }) => route === 'PUT /v1/ai/speech-providers/google/key');
  expect(JSON.parse(sent?.body ?? '{}')).toEqual({ key: KEY });
  // The field is gone, and no text on the screen holds the key.
  expect(screen.queryByTestId('speech-google-key')).toBeNull();
  expect(screen.queryByText(new RegExp(KEY))).toBeNull();
  expect(screen.getByTestId('speech-google-key-replace')).toBeOnTheScreen();
});

test('a key with spaces cannot be saved', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [json(LIST)],
  });
  await open();
  await fireEvent.changeText(await screen.findByTestId('speech-google-key'), 'two words key');
  expect(screen.getByText('Paste the whole key, without spaces.')).toBeOnTheScreen();
  expect(screen.getByTestId('speech-google-key-save')).toBeDisabled();
});

test('turns Azure on and saves its region', async () => {
  const calls = serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [json(LIST)],
    'PUT /v1/ai/speech-providers/azure': [
      json(provider('azure', { enabled: true })),
      json(provider('azure', { enabled: true, region: 'westeurope' })),
    ],
  });
  await open();
  const azure = await screen.findByTestId('speech-azure');
  await fireEvent.press(within(azure).getByRole('radio', { name: 'On' }));
  await waitFor(() => {
    expect(azure).toHaveTextContent(/Needs a key/);
  });
  await fireEvent.changeText(screen.getByTestId('speech-azure-region'), 'westeurope');
  await fireEvent.press(screen.getByTestId('speech-azure-region-save'));
  await waitFor(() => {
    expect(screen.getByTestId('speech-azure-region-save')).toBeDisabled();
  });
  expect(
    calls
      .filter(({ route }) => route === 'PUT /v1/ai/speech-providers/azure')
      .map(({ body }) => JSON.parse(body) as unknown),
  ).toEqual([{ enabled: true }, { enabled: true, region: 'westeurope' }]);
});

test('[F0.9] the connection test says what the provider heard, or why it failed', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [
      json({
        ...LIST,
        providers: [provider('elevenlabs', { enabled: true, key: SET, usable: true })],
      }),
    ],
    'POST /v1/ai/speech-providers/elevenlabs/test': [
      json({ ok: true, heard: 'ده اختبار صغير', reason: null, step: null, latency_ms: 2140 }),
      json({ ok: false, heard: null, reason: 'key_rejected', step: 'speak', latency_ms: 300 }),
      json({ ok: false, heard: null, reason: 'key_unreadable', step: null, latency_ms: 0 }),
    ],
  });
  await open();
  await fireEvent.press(await screen.findByTestId('speech-elevenlabs-test'));
  expect(await screen.findByTestId('speech-elevenlabs-test-result')).toHaveTextContent(
    /Works\. It heard: «ده اختبار صغير» \(2\.1 s\)/,
  );
  await fireEvent.press(screen.getByTestId('speech-elevenlabs-test'));
  await waitFor(() => {
    expect(screen.getByTestId('speech-elevenlabs-test-result')).toHaveTextContent(
      'The provider refused the key.',
    );
  });
  await fireEvent.press(screen.getByTestId('speech-elevenlabs-test'));
  await waitFor(() => {
    expect(screen.getByTestId('speech-elevenlabs-test-result')).toHaveTextContent(
      "The stored key can't be read. Enter it again.",
    );
  });
});

test('without a master key on the server, no key can be entered', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [json({ ...LIST, can_store_keys: false })],
  });
  await open();
  expect(await screen.findByTestId('speech-no-master-key')).toBeOnTheScreen();
  expect(screen.queryByTestId('speech-google-key')).toBeNull();
});

test('a member is told the section is not theirs', async () => {
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [problem(403, 'E_FORBIDDEN')],
  });
  await open();
  expect(await screen.findByTestId('speech-error')).toBeOnTheScreen();
  expect(screen.queryByTestId('speech-google')).toBeNull();
});

test('Arabic', async () => {
  speak('ar-EG');
  serve({
    'POST /v1/auth/refresh': [json(SESSION)],
    'GET /v1/ai/speech-providers': [json(LIST)],
  });
  await open();
  expect(await screen.findByTestId('speech-google')).toHaveTextContent(
    /Google Cloud speech.*مقفول/,
  );
  expect(screen.getByText('مزوّدين الصوت')).toBeOnTheScreen();
});
