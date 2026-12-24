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

test(`[T0.5-13] two tabs share one database: a choice in one shows in the other without PowerSync`, async ({
  page,
  words,
  language,
  browserName,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const second = await page.context().newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { name: words.home })).toBeVisible();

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
  // SimpleOpfsVFS keeps each database as a folder of two files below `powersync/`.
  const found = await page.evaluate(async () => {
    const list = async (folder: FileSystemDirectoryHandle) => {
      const names: string[] = [];
      for await (const name of folder.keys()) names.push(name);
      return names;
    };
    const databases = (await indexedDB.databases()).map(({ name }) => name ?? '');
    let root: FileSystemDirectoryHandle;
    try {
      root = await navigator.storage.getDirectory();
    } catch {
      return { hasOpfs: false, names: [], files: [], databases };
    }
    const folder = await root.getDirectoryHandle('powersync');
    const names = await list(folder);
    const first = names.find((name) => name.startsWith('dawwen-'));
    const files = first ? await list(await folder.getDirectoryHandle(first)) : [];
    return { hasOpfs: true, names, files, databases };
  });
  const inIndexedDb = found.databases.some((name) => /^dawwen-[\w-]+\.db$/.test(name));
  // Playwright's WebKit refuses OPFS; Safari has it (the owner's checklist of SPIKE-01).
  if (browserName !== 'webkit') expect(found.hasOpfs).toBe(true);
  if (found.hasOpfs) {
    expect(found.names).toContainEqual(expect.stringMatching(/^dawwen-[\w-]+\.db$/));
    expect(found.files.toSorted()).toEqual(['database', 'journal']);
    expect(inIndexedDb).toBe(false);
  } else {
    expect(inIndexedDb).toBe(true);
  }
});
