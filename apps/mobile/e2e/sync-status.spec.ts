// SPDX-License-Identifier: AGPL-3.0-only
// The sync indicator and its details in the browser (T0.5-10). Offline is PowerSync stopped (`losePowerSync`): the
// browser's `setOffline` leaves the open stream of PowerSync's worker alone (SPIKE-01). "Update required" is the API's
// `426 E_CLIENT_TOO_OLD` to the token request of this page; the real gate is tested in apps/api.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';
import { losePowerSync, restartApi, restartPowerSync } from './stack';

// Two more sign-ins than one API process allows next to the other specs: a new process, then PowerSync for its new keys.
test.beforeAll(async () => {
  await restartApi();
  await restartPowerSync();
});

const indicator = (page: Page) => page.getByTestId('sync-status');

test(`[T0.5-10] the indicator follows the connection, and its details sync now`, async ({
  page,
  words,
  language,
}) => {
  await signInByCode(page, words, await newOwner(language));
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });

  await indicator(page).click();
  const sheet = page.getByRole('dialog', { name: words.syncTitle });
  await expect(sheet).toBeVisible();
  // A time of today, in the digits and words of the language.
  await expect(sheet.getByTestId('sync-detail-last')).toContainText(/\d{1,2}:\d\d/);
  await expect(sheet.getByTestId('sync-detail-pending')).toContainText('0');
  await sheet.getByRole('button', { name: words.syncNow }).click();
  await expect(sheet.getByTestId('sync-detail-status')).toContainText(words.synced, {
    timeout: 30_000,
  });
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  const connection = await losePowerSync();
  try {
    await expect(indicator(page)).toHaveAccessibleName(words.offline, { timeout: 30_000 });
    // It never stands in the way: the rest of the page still works.
    await expect(page.getByRole('button', { name: words.signOut })).toBeEnabled();
  } finally {
    await connection.reconnect();
  }
  // Back with "Sync now". PowerSync would also connect by itself; that the button connects at once is a unit test.
  await indicator(page).click();
  await page.getByRole('button', { name: words.syncNow }).click();
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
});

test(`[F0.5-AC12] a build that the server refuses shows "update required" and keeps the app usable`, async ({
  page,
  words,
  language,
}) => {
  // The API refuses this build from the first token on.
  await page.route('**/v1/sync/token', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.continue();
    // The answer of the real API keeps its headers for CORS; only its status and body change.
    const response = await route.fetch();
    return route.fulfill({
      response,
      status: 426,
      contentType: 'application/problem+json',
      body: JSON.stringify({
        type: 'about:blank',
        title: 'Upgrade Required',
        status: 426,
        code: 'E_CLIENT_TOO_OLD',
      }),
    });
  });
  await signInByCode(page, words, await newOwner(language));

  const banner = page.getByRole('alert').filter({ hasText: words.updateRequired });
  await expect(banner).toBeVisible({ timeout: 30_000 });
  await expect(indicator(page)).toHaveAccessibleName(words.syncProblem);
  await expect(page.getByRole('button', { name: words.signOut })).toBeEnabled();
  await expect(page.getByRole('button', { name: words.passkeys })).toBeEnabled();

  // An update arrives (here: the API accepts the build again), and sync goes on.
  await page.unroute('**/v1/sync/token');
  await indicator(page).click();
  await page.getByRole('button', { name: words.syncNow }).click();
  await expect(banner).toBeHidden({ timeout: 30_000 });
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
});
