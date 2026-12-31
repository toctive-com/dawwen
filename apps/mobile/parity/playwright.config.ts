// SPDX-License-Identifier: AGPL-3.0-only
// Prayer-time parity across engines (F5.6 AC 2, T5.6-08): `packages/core` in Chromium (Chrome, Edge, Android
// webviews and the Windows desktop webview), WebKit (Safari, the iOS and macOS webviews, the Linux desktop webview) and
// Firefox, against Node. Needs no stack and no app build: `pnpm --filter @dawwen/mobile parity`.
import { defineConfig, devices } from '@playwright/test';

const isCI = process.env['CI'] !== undefined;

const ENGINES = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
};

export default defineConfig({
  testDir: '.',
  outputDir: '../build/parity',
  reporter: isCI ? [['github'], ['line']] : 'line',
  forbidOnly: isCI,
  retries: 0,
  projects: Object.entries(ENGINES).map(([name, device]) => ({ name, use: device })),
});
