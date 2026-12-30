// SPDX-License-Identifier: AGPL-3.0-only
// The sync indicator and its details in the browser (T0.5-10). Offline is PowerSync stopped (`losePowerSync`): the
// browser's `setOffline` leaves the open stream of PowerSync's worker alone (SPIKE-01). "Update required" is the API's
// `426 E_CLIENT_TOO_OLD` to a request of this page, played by the test; the real gate is tested in apps/api
// (powersync.integration.test.ts). An update is the same page served with another build number (`updateTheBuild`).
import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures';
import { newOwner, openSettings, signInByCode } from './steps';
import { losePowerSync, restartApi, restartPowerSync, themeOnServer } from './stack';

// Two more sign-ins than one API process allows next to the other specs: a new process, then PowerSync for its new keys.
test.beforeAll(async () => {
  await restartApi();
  await restartPowerSync();
});

const indicator = (page: Page) => page.getByTestId('sync-status');

/** The API's answer to a build below `MIN_CLIENT_BUILD_WEB`, without the request reaching it. */
async function refuseTheBuild(route: Route): Promise<void> {
  const request = route.request();
  if (request.method() === 'OPTIONS') return route.continue();
  const origin = (await request.headerValue('origin')) ?? '';
  return route.fulfill({
    status: 426,
    contentType: 'application/problem+json',
    // What the API's CORS answers to the web app (apps/api/src/cors.ts).
    headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
    body: JSON.stringify({
      type: 'about:blank',
      title: 'Upgrade Required',
      status: 426,
      code: 'E_CLIENT_TOO_OLD',
    }),
  });
}

/**
 * Serves the app from now on as a build with another number, as an update would: the build id of the web app is
 * `web-<EXPO_PUBLIC_BUILD_NUMBER>`, written into the bundle when it is built (src/sync/start.ts), and the stack has one
 * image. The device keeps its database across the reload, as it keeps it across an update.
 */
async function updateTheBuild(page: Page, number: string): Promise<{ rewritten: () => number }> {
  let rewritten = 0;
  await page.route('**/_expo/static/js/**/*.js', async (route) => {
    // Plain text: Firefox asks for zstd, which Playwright's fetch does not decode.
    const headers = { ...route.request().headers(), 'accept-encoding': 'identity' };
    const response = await route.fetch({ headers });
    const code = await response.text();
    const updated = code.replace(/\$\{\w+\.BUILD_NUMBER\}/g, number);
    if (updated === code) return route.continue();
    rewritten += 1;
    return route.fulfill({ response, body: updated });
  });
  await page.reload();
  return { rewritten: () => rewritten };
}

test(`[T0.5-10] the indicator follows the connection, and its details sync now`, async ({
  page,
  words,
  language,
}) => {
  await signInByCode(page, words, await newOwner(language));
  // Settings → Account, for the buttons below the header that must keep working.
  await openSettings(page, words, 'account');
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
    await expect(page.getByRole('button', { name: words.signOut, exact: true })).toBeEnabled();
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
  await openSettings(page, words, 'account');
  await expect(page.getByRole('button', { name: words.signOut, exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: words.passkeys, exact: true })).toBeEnabled();

  // An update arrives (here: the API accepts the build again), and sync goes on.
  await page.unroute('**/v1/sync/token');
  await indicator(page).click();
  await page.getByRole('button', { name: words.syncNow }).click();
  await expect(banner).toBeHidden({ timeout: 30_000 });
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
});

test(`[F0.5-AC12] [T0.5-10] a change that a refused build uploads waits for the update, which sends it`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await openSettings(page, words, 'language');
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
  const before = await themeOnServer(email);
  expect(before).not.toBe('dark');

  // The token still works, so the stream does; the upload is refused before the server runs anything.
  await page.route('**/v1/sync/upload', refuseTheBuild);
  await page
    .getByRole('radiogroup', { name: words.theme })
    .getByRole('radio', { name: words.darkTheme })
    .click();

  // The command left the queue for the kept ones: the notice, the banner and the row of the details say so.
  await expect(page.getByTestId('toast')).toContainText(words.oneWaitingNotice, {
    timeout: 30_000,
  });
  await expect(page.getByRole('alert').filter({ hasText: words.updateRequired })).toBeVisible();
  await expect(indicator(page)).toHaveAccessibleName(words.syncProblem);
  await indicator(page).click();
  const sheet = page.getByRole('dialog', { name: words.syncTitle });
  await expect(sheet.getByTestId('sync-waiting-for-update')).toContainText(
    words.oneWaitingForUpdate,
  );
  await expect(sheet.getByTestId('sync-detail-pending')).toContainText(/[0٠]/);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(await themeOnServer(email)).toBe(before);

  // The update: the server takes the new build, and the device sends what it kept.
  await page.unroute('**/v1/sync/upload');
  const update = await updateTheBuild(page, '1');
  await expect(page.getByRole('heading', { name: words.settings, exact: true })).toBeVisible();
  expect(update.rewritten()).toBe(1);
  await expect.poll(() => themeOnServer(email), { timeout: 30_000 }).toBe('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 30_000 });
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
  await indicator(page).click();
  await expect(page.getByTestId('sync-waiting-for-update')).toBeHidden();
});
