// SPDX-License-Identifier: AGPL-3.0-only
// The web app in three browser engines, in Arabic and in English, against the stack of infra/compose/compose.e2e.yml
// (docs/dev-setup.md, "End-to-end tests"). global-setup.ts starts the stack; CI runs one project per job.
import { defineConfig, devices } from '@playwright/test';
import type { Options } from './fixtures';
import { LANGUAGES, type Language } from './languages';
import { WEB } from './ports';

const isCI = process.env['CI'] !== undefined;

const ENGINES = {
  chromium: {
    ...devices['Desktop Chrome'],
    launchOptions: { args: ['--ignore-certificate-errors'] },
  },
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

export default defineConfig<Options>({
  testDir: '.',
  outputDir: '../build/e2e',
  // The JSON results tell nightly.yml which tests passed only on the retry (tools/scripts/quarantine.ts).
  reporter: isCI
    ? [
        ['github'],
        ['html', { open: 'never', outputFolder: '../build/e2e-report' }],
        ['json', { outputFile: '../build/e2e-results.json' }],
      ]
    : 'line',
  forbidOnly: isCI,
  globalSetup: './global-setup.ts',
  // One API with limits per address: the tests take turns.
  workers: 1,
  retries: isCI ? 1 : 0,
  use: {
    baseURL: WEB,
    // The certificate of `edge` in compose.e2e.yml, which no browser knows.
    ignoreHTTPSErrors: true,
    // The zone of a fresh owner, so the travel question (F0.9 Language & region) only comes where a spec asks for it.
    timezoneId: 'Africa/Cairo',
    trace: 'retain-on-failure',
  },
  projects: Object.entries(ENGINES).flatMap(([engine, device]) =>
    Object.entries(LANGUAGES).map(([language, { locale }]) => ({
      name: `${engine}-${language}`,
      use: { ...device, locale, language: language as Language },
    })),
  ),
});
