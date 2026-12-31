// SPDX-License-Identifier: AGPL-3.0-only
// «بلّغ عن مشكلة» (E0 F0.9, T0.9-16, AC 10): the sheet shows the ids it will put in the draft, opens the GitHub form in
// the browser with ids only, and sends nothing by itself. The rules of the draft are tested in packages/core
// (settings/report-problem.test.ts); here the app fills in the ids of the device and the capture.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOGFOOD_TAG } from '@dawwen/core';
import { DirectionProvider } from '@dawwen/ui';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { getLocales } from 'expo-localization';
import * as Linking from 'expo-linking';
import { renderRouter } from 'expo-router/testing-library';
import { I18nProvider } from '../src/i18n';
import { ReportProblemButton } from '../src/report/report-problem';
import { startSync } from '../src/sync/start';
import { AppThemeProvider } from '../src/theme';
import { items, SIGNED_IN } from './secure-store';
import { createFakeClient, SyncProvider } from './sync-client';

jest.mock('../src/sync/start', () => ({ startSync: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn() }));
jest.mock('expo-linking', () => ({
  ...jest.requireActual<object>('expo-linking'),
  openURL: jest.fn(() => Promise.resolve(true)),
}));

const CAPTURE = '01900000-0000-7000-8000-0000000000c1';

function speak(language: 'ar-EG' | 'en-US') {
  jest
    .mocked(getLocales)
    .mockReturnValue([{ languageTag: language }] as unknown as ReturnType<typeof getLocales>);
}

/** The address the last press opened. */
function opened(): URL {
  const calls = jest.mocked(Linking.openURL).mock.calls;
  return new URL(String(calls.at(-1)?.[0]));
}

beforeEach(() => jest.mocked(Linking.openURL).mockClear());

test('[T0.9-16] Settings → About opens the sheet, and the draft opens in the browser with ids only', async () => {
  speak('ar-EG');
  items.set('dawwen.session', JSON.stringify(SIGNED_IN));
  const fake = createFakeClient();
  jest.mocked(startSync).mockResolvedValue({ client: fake.client, api: {} } as never);
  await renderRouter('./app', { initialUrl: '/settings/about' });
  await fireEvent.press(await screen.findByRole('button', { name: 'بلّغ عن مشكلة' }));

  expect(screen.getByTestId('report-public-notice')).toHaveTextContent(/GitHub، وده مكان عام/);
  const ids = screen.getByTestId('report-ids');
  expect(within(ids).getByText('locale: ar')).toBeOnTheScreen();
  // Nothing has left the app yet.
  expect(Linking.openURL).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId('report-details'), 'الإعدادات مش بتحفظ');
  await fireEvent.press(screen.getByRole('button', { name: 'فتح المسودة على GitHub' }));
  expect(Linking.openURL).toHaveBeenCalledTimes(1);
  const url = opened();
  expect(url.pathname).toBe('/toctive-com/dawwen/issues/new');
  expect(url.searchParams.get('template')).toBe('dogfood-capture.yml');
  expect(url.searchParams.get('ids')).toMatch(/^platform: (ios|android)$/m);
  expect(url.searchParams.get('ids')).toContain('locale: ar');
  expect(url.searchParams.get('what')).toBe('الإعدادات مش بتحفظ');
  // From About there is no capture.
  expect(url.searchParams.get('ids')).not.toContain('capture_id');
  await waitFor(() => expect(screen.queryByTestId('report-ids')).toBeNull());
});

test('[T0.9-16] AC 10: from a capture, the draft has its id and pipeline state and no text of it', async () => {
  speak('en-US');
  const { client } = createFakeClient({ connected: false });
  await render(
    <SyncProvider client={client}>
      <I18nProvider>
        <AppThemeProvider>
          <DirectionProvider direction="ltr">
            <ReportProblemButton
              capture={{
                capture_id: CAPTURE,
                pipeline_state: 'failed',
                failure_code: 'E_MEDIA_REJECTED',
                // A caller that passes more than ids: the type refuses it, and so does the draft.
                ...({ transcript: 'call Ahmed about the rent' } as object),
              }}
            />
          </DirectionProvider>
        </AppThemeProvider>
      </I18nProvider>
    </SyncProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Report a problem' }));
  expect(screen.getByText(`capture_id: ${CAPTURE}`)).toBeOnTheScreen();
  expect(screen.getByText('pipeline_state: failed')).toBeOnTheScreen();
  expect(screen.getByText('sync_state: offline')).toBeOnTheScreen();
  expect(screen.getByTestId('report-private-note-later')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Open the draft on GitHub' }));
  const url = opened();
  expect(url.searchParams.get('title')).toBe(`dogfood: capture ${CAPTURE}`);
  expect(url.searchParams.get('ids')).toContain('failure_code: E_MEDIA_REJECTED');
  expect(decodeURIComponent(url.href)).not.toMatch(/Ahmed|rent/);
  expect(url.searchParams.has('what')).toBe(false);
});

test('[T0.9-16] the issue form has the fields the draft fills in, and its label', () => {
  const form = readFileSync(
    join(__dirname, '../../../.github/ISSUE_TEMPLATE/dogfood-capture.yml'),
    'utf8',
  );
  expect(form).toContain(`labels: [${DOGFOOD_TAG}]`);
  for (const field of ['ids', 'what']) expect(form).toContain(`id: ${field}\n`);
});
