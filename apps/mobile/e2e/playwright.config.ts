// SPDX-License-Identifier: AGPL-3.0-only
// The web app in a browser against the real API (docs/dev-setup.md, "End-to-end tests"). Needs Docker for the database.
import { defineConfig, devices } from '@playwright/test';
import { API, CONTROL, portOf, WEB } from './ports';

const isCI = process.env['CI'] !== undefined;

export default defineConfig({
  testDir: '.',
  outputDir: '../build/e2e',
  reporter: isCI
    ? [['github'], ['html', { open: 'never', outputFolder: '../build/e2e-report' }]]
    : 'line',
  forbidOnly: isCI,
  // One API with limits per address: the tests take turns.
  workers: 1,
  retries: isCI ? 1 : 0,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: WEB,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @dawwen/api e2e:server',
      url: `${API}/healthz`,
      env: { PORT: portOf(API), E2E_CONTROL_PORT: portOf(CONTROL), WEB_ORIGIN: WEB },
      timeout: 180_000,
      reuseExistingServer: false,
    },
    {
      // A web export of its own, which calls the API above.
      command: `pnpm exec expo export --platform web --output-dir build/e2e-web && pnpm exec vite preview --outDir build/e2e-web --port ${portOf(WEB)} --strictPort`,
      cwd: '..',
      env: { EXPO_PUBLIC_API_URL: API },
      url: WEB,
      timeout: 300_000,
      reuseExistingServer: false,
    },
  ],
});
