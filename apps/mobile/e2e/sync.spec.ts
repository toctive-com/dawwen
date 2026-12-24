// SPDX-License-Identifier: AGPL-3.0-only
// Sync in the browser (T0.5-07, SPIKE-01 web leg): PowerSync's worker and SQLite in the page, the token of the API, the
// stream through `edge`. Another device changes the settings of the account, and the page follows, also after it lost
// the connection to PowerSync for a while.
import { newOwner, signInByCode } from './steps';
import { expect, test } from './fixtures';
import { LANGUAGES } from './languages';
import { changeSettings, losePowerSync, restartPowerSync } from './stack';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

test(`[T0.5-07] the theme and the language of the account reach the browser, also after a lost connection`, async ({
  page,
  words,
  language,
}) => {
  const other = language === 'ar' ? 'en' : 'ar';
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const html = page.locator('html');

  await changeSettings(email, { theme: 'dark', locale: other });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('dir', LANGUAGES[other].dir);
  await expect(page.getByRole('heading', { name: LANGUAGES[other].home })).toBeVisible();

  // Without PowerSync nothing arrives, and the page keeps working with what it has.
  const connection = await losePowerSync();
  try {
    await changeSettings(email, { theme: 'light', locale: language });
    // PowerSync would have streamed it within this time (the first change took well under a second).
    await page.waitForTimeout(3_000);
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: LANGUAGES[other].home })).toBeVisible();
  } finally {
    await connection.reconnect();
  }

  // The device connects again by itself and catches up.
  await expect(html).toHaveAttribute('data-theme', 'light', { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();
  await expect(html).toHaveAttribute('dir', words.dir);
});
