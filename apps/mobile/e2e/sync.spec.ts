// SPDX-License-Identifier: AGPL-3.0-only
// Sync in the browser (T0.5-07, SPIKE-01 web leg): PowerSync's worker and SQLite in the page, the token of the API, the
// stream through `edge`. Another device changes the settings of the account, and the page follows, also after it lost
// the connection to PowerSync for a while.
import { newOwner, openSettings, signInByCode } from './steps';
import { expect, test } from './fixtures';
import { LANGUAGES } from './languages';
import { changeSettings, losePowerSync, restartPowerSync, themeOnServer } from './stack';
import { DATABASE, stores } from './storage';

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
  await expect(
    page.getByRole('heading', { name: LANGUAGES[other].today, exact: true }),
  ).toBeVisible();

  // Without PowerSync nothing arrives, and the page keeps working with what it has.
  const connection = await losePowerSync();
  try {
    await changeSettings(email, { theme: 'light', locale: language });
    // PowerSync would have streamed it within this time (the first change took well under a second).
    await page.waitForTimeout(3_000);
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(
      page.getByRole('heading', { name: LANGUAGES[other].today, exact: true }),
    ).toBeVisible();
  } finally {
    await connection.reconnect();
  }

  // The device connects again by itself and catches up.
  await expect(html).toHaveAttribute('data-theme', 'light', { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
  await expect(html).toHaveAttribute('dir', words.dir);
});

test(`[T0.5-13] after a burst of writes and a reload, the page opens its database and changes still arrive`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const html = page.locator('html');
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(html).toHaveAttribute('data-theme', 'dark');

  // A burst of commands that ends on light, which neither the server nor an earlier command of the burst has: light on
  // the server then means the last command arrived, not the first (T0.5-13). The reloads come once it has and the device
  // says nothing waits: a command still being written when the page goes away is not on the device (Firefox writes
  // through its shared worker, slower than the 70 ms between a last click and a reload), and a command that uploads
  // after another device's change wins over it (§3.4), as it should.
  await openSettings(page, words, 'language');
  const themes = page.getByRole('radiogroup', { name: words.theme });
  for (const choice of [words.systemTheme, words.darkTheme, words.lightTheme]) {
    await themes.getByRole('radio', { name: choice }).click();
  }
  await expect.poll(() => themeOnServer(email), { timeout: 15_000 }).toBe('light');
  await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
    timeout: 30_000,
  });

  await page.reload();
  await expect(themes.getByRole('radio', { name: words.lightTheme })).toBeChecked();
  // Once more right away, as a user who reloads twice; then another device changes the theme.
  await page.reload();
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(themes.getByRole('radio', { name: words.darkTheme })).toBeChecked();
});

test(`[T0.5-13] two tabs share one database: a choice in one shows in the other without PowerSync`, async ({
  page,
  words,
  language,
  browserName,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await openSettings(page, words, 'language');
  const second = await page.context().newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { name: words.today, exact: true })).toBeVisible();

  // Both tabs have the row of the account before PowerSync goes away.
  await changeSettings(email, { theme: 'light', locale: language });
  for (const tab of [page, second]) {
    await expect(tab.locator('html')).toHaveAttribute('data-theme', 'light');
  }

  const connection = await losePowerSync();
  try {
    await page
      .getByRole('radiogroup', { name: words.theme })
      .getByRole('radio', { name: words.darkTheme })
      .click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    // Nothing streams now: the other tab reads the change from the database that both share.
    await expect(second.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await connection.reconnect();
  }

  // Safari deletes a site's storage after 7 days without a visit; the home screen says so (F0.5 "Web specifics").
  const notice = second.getByText(words.safariStorage);
  if (browserName === 'webkit') await expect(notice).toBeVisible();
  else await expect(notice).toHaveCount(0);
});

test(`[T0.5-13] the database is in OPFS where the browser has it, otherwise in IndexedDB`, async ({
  page,
  words,
  language,
  browserName,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const found = await stores(page);
  const inIndexedDb = found.indexedDb.some((name) => DATABASE.test(name));
  // Playwright's WebKit refuses OPFS; Safari has it (the owner's checklist of SPIKE-01).
  if (browserName !== 'webkit') expect(found.hasOpfs).toBe(true);
  if (found.hasOpfs) {
    expect(found.opfs).toContainEqual(expect.stringMatching(DATABASE));
    expect(found.files.toSorted()).toEqual(['database', 'journal']);
    expect(inIndexedDb).toBe(false);
  } else {
    expect(inIndexedDb).toBe(true);
  }
});
