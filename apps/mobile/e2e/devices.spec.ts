// SPDX-License-Identifier: AGPL-3.0-only
// The devices of Settings → Account & devices (F0.4, T0.4-09) against the real API: two browser contexts are two devices
// of one owner. One removes the other, which is signed out at its next request and erases its database.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { WEB } from './ports';
import { askForMail, newOwner, nthMail, openSettings, signInByCode } from './steps';
import { DATABASE, stores } from './storage';

/** Whether the page holds a database of a user, in OPFS or in IndexedDB. */
async function hasDatabase(page: Page): Promise<boolean> {
  const { opfs, indexedDb } = await stores(page);
  return [...opfs, ...indexedDb].some((name) => DATABASE.test(name));
}

test('[F0.4-AC6] the owner removes another device, which is signed out and erases its database', async ({
  page,
  browser,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);

  // A second device: another browser profile, signed in with the code of the second mail.
  const laptop = await browser.newContext({
    locale: words.locale,
    timezoneId: 'Africa/Cairo',
    ignoreHTTPSErrors: true,
    baseURL: WEB,
  });
  try {
    const other = await laptop.newPage();
    await askForMail(other, words, email);
    await other.getByLabel(words.code).fill((await nthMail(email, 2)).code);
    await other.getByRole('button', { name: words.submit, exact: true }).click();
    await expect(other.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
    await expect.poll(() => hasDatabase(other)).toBe(true);

    await openSettings(page, words, 'account');
    const devices = page.getByTestId('devices');
    await expect(devices.getByRole('heading', { name: words.devicesHeading })).toBeVisible();
    await expect(devices.getByTestId('device-current')).toContainText(words.thisDevice);
    await expect(devices.getByTestId('device')).toHaveCount(1);

    await devices.getByRole('button', { name: words.removeDevice, exact: true }).click();
    await page.getByRole('button', { name: words.removeAndErase, exact: true }).click();
    await expect(page.getByText(words.deviceRemoved)).toBeVisible();
    await expect(devices.getByText(words.noOtherDevice)).toBeVisible();

    // The removed device learns it at its next request: the sign-in page says why, and its database is gone.
    await other.reload();
    await expect(other).toHaveURL(/\/sign-in$/);
    await expect(other.getByText(words.deviceRemovedNotice)).toBeVisible();
    await expect.poll(() => hasDatabase(other)).toBe(false);

    // The device that removed it keeps working.
    await page.reload();
    await expect(page.getByTestId('device-current')).toBeVisible();
  } finally {
    await laptop.close();
  }
});
