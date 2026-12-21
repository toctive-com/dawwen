// SPDX-License-Identifier: AGPL-3.0-only
// The pictures of the gallery (docs/design-system.md, "The gallery").
import { defineConfig, devices } from '@playwright/test';

const PORT = 6007;
const isCI = process.env['CI'] !== undefined;

export default defineConfig({
  testDir: '.',
  outputDir: '../build/differences',
  reporter: isCI
    ? [['github'], ['html', { open: 'never', outputFolder: '../build/report' }]]
    : 'line',
  forbidOnly: isCI,
  fullyParallel: true,
  // CI never makes a picture: one that is missing must fail.
  updateSnapshots: isCI ? 'none' : 'missing',
  snapshotPathTemplate: '{testDir}/pictures/{arg}{ext}',
  // The usual tolerance (0.2) hides a colour that is a little different.
  expect: { toHaveScreenshot: { threshold: 0.01 } },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${String(PORT)}`,
    contextOptions: { reducedMotion: 'reduce' },
    // The same letters on every computer, whatever its settings for fonts are.
    launchOptions: { args: ['--font-render-hinting=none', '--disable-lcd-text'] },
  },
  webServer: {
    command: `vite preview --outDir ../build/gallery --port ${String(PORT)} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
  },
});
