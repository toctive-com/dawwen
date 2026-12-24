// SPDX-License-Identifier: AGPL-3.0-only
// Screenshots of every screen in a pseudo-locale (06-quality §4.1, nightly.yml). `pnpm e2e:pseudo` runs this once per
// pseudo-locale (run.ts); the pictures are in build/pseudo-screens. Only a development build shows a pseudo-locale, so
// this runs the development server, without an API: the screens that need an account are not reached yet.
import { defineConfig, devices } from '@playwright/test';

const isCI = process.env['CI'] !== undefined;
const locale = (process.env['EXPO_PUBLIC_PSEUDO_LOCALE'] as string | undefined) ?? 'en-XA';
const PORT = 8095;

export default defineConfig({
  testDir: '.',
  outputDir: `../build/pseudo-results/${locale}`,
  reporter: isCI ? [['github'], ['line']] : 'line',
  forbidOnly: isCI,
  // The development server builds each screen when it is first opened.
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
  projects: [{ name: locale, use: { baseURL: `http://127.0.0.1:${String(PORT)}` } }],
  webServer: {
    // CI=1 keeps Expo from asking questions and from opening a browser.
    command: `pnpm exec expo start --web --clear --port ${String(PORT)}`,
    env: { CI: '1', EXPO_PUBLIC_PSEUDO_LOCALE: locale },
    url: `http://127.0.0.1:${String(PORT)}/`,
    cwd: '..',
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
