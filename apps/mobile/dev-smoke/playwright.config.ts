// SPDX-License-Identifier: AGPL-3.0-only
// The browser half of `pnpm dev:smoke` (tools/scripts/dev-smoke.ts, F0.1 AC 1): the web app of `pnpm dev`, which the
// script has started, in Arabic. It gets what is left of the 5 minutes of the script.
import { defineConfig, devices } from '@playwright/test';

const isCI = process.env['CI'] !== undefined;
const deadline = Number(
  (process.env['DEV_SMOKE_DEADLINE'] as string | undefined) ?? Date.now() + 5 * 60_000,
);

export default defineConfig({
  testDir: '.',
  outputDir: '../build/dev-smoke/results',
  reporter: isCI ? [['github'], ['line']] : 'line',
  forbidOnly: isCI,
  retries: 0,
  timeout: Math.max(deadline - Date.now(), 10_000),
  // Metro builds the bundle when the browser first asks for it.
  expect: { timeout: 120_000 },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:8081',
    locale: 'ar-EG',
    trace: 'retain-on-failure',
  },
});
