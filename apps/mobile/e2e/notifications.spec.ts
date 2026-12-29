// SPDX-License-Identifier: AGPL-3.0-only
// The notification inbox and the unread count in the title of the tab (E4 F4.3 Behavior 8, T4.3-09): notifications that
// the server wrote reach the browser through PowerSync, and reading and dismissing them here reach the server.
import { expect, test } from './fixtures';
import { addNotifications, notificationStatesOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

test('[F4.3] the Inbox lists the notifications, the tab title counts the unread ones, and reading them all clears it', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page
    .getByRole('navigation', { name: words.navigation })
    .getByRole('link', { name: words.inbox })
    .click();

  await addNotifications(email, [
    { kind: 'reminder', title: 'كلم المحاسب' },
    { kind: 'reminder', title: 'Send the invoice' },
    // A capture confirmation is listed, but never counted.
    { kind: 'capture_result', title: 'اتسجلت' },
  ]);
  const list = page.getByTestId('notifications');
  await expect(list.getByRole('heading', { name: words.notifications })).toBeVisible();
  await expect(list.getByText('كلم المحاسب')).toBeVisible();
  await expect(list.getByText('Send the invoice')).toBeVisible();
  await expect(list.getByText('اتسجلت')).toBeVisible();
  await expect(page).toHaveTitle(/^\(2\) /);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);

  await list.getByRole('button', { name: words.markAllRead }).click();
  await expect(page).not.toHaveTitle(/^\(/);
  await expect(list.getByRole('button', { name: words.markAllRead })).toHaveCount(0);
  await expect.poll(() => notificationStatesOnServer(email)).toBe('3 0');

  // Dismissed here, gone from the list, and dismissed on the server for the other devices.
  await list.getByRole('button', { name: words.dismiss }).first().click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect.poll(() => notificationStatesOnServer(email)).toBe('3 1');
});
