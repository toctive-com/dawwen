// SPDX-License-Identifier: AGPL-3.0-only
// People (E4 F4.4, T4.4-05) in the browser, in both directions: the registered empty state, then the directory as
// PowerSync brings it, searched by any spelling of a name, filtered, and a person page with what waits on him. The
// screens' own cases are in test/people.test.tsx; the joins in test/people-directory.test.ts.
import { expect, test } from './fixtures';
import { addPeople, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const HASSAN = 'حسن المخزن';
const KARIM = 'كريم الألوميتال';

test('[F4.4-AC9] [F4.4-AC5] People: empty state, search in every spelling, filters and the person page', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const sidebar = page.getByRole('navigation', { name: words.navigation });

  await test.step('with nobody yet, People shows its empty state, and "add a person" opens the editor', async () => {
    await sidebar.getByRole('link', { name: words.people }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByText(words.peopleEmpty)).toBeVisible();
    await page.getByRole('button', { name: words.addPerson }).click();
    await expect(page).toHaveURL(/\/people\/new$/);
    await expect(page.getByText(words.editorSoon)).toBeVisible();
    await page.getByRole('button', { name: words.back }).click();
    await expect(page).toHaveURL(/\/people$/);
  });

  await addPeople(email);
  const list = page.getByTestId('people-list');
  const rows = list.getByRole('listitem');

  await test.step('the people arrive through sync, right to left in Arabic', async () => {
    await expect(rows).toHaveCount(2);
    await expect(list).toContainText(HASSAN);
    await expect(list).toContainText(KARIM);
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  });

  const search = page.getByLabel(words.searchPeople);
  await test.step('a search finds Hassan by any of his names: Arabic, Latin, Franco, with a title', async () => {
    for (const query of ['حسن', 'Hassan', '7assan', 'الواد حسن']) {
      await search.fill(query);
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(HASSAN);
    }
    await search.fill('nobody');
    await expect(page.getByText(words.noMatch)).toBeVisible();
    await search.fill('');
    await expect(rows).toHaveCount(2);
  });

  await test.step('filters keep a relationship, and the people something waits on', async () => {
    const supplier = page.getByRole('checkbox', { name: words.supplier });
    await supplier.click();
    await expect(supplier).toBeChecked();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(KARIM);
    await supplier.click();

    await page.getByRole('checkbox', { name: words.waitingFilter }).click();
    await expect(page).toHaveURL(/\/people\?filter=waiting$/);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(HASSAN);
  });

  await test.step('the person page lists exactly the open items waiting on him', async () => {
    await rows.first().getByRole('button').first().click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: HASSAN, exact: true })).toBeVisible();
    await expect(page.getByText('Hassan', { exact: true })).toBeVisible();
    const waiting = page.getByTestId('section-waiting');
    await expect(waiting.getByRole('heading', { name: words.waitingOn })).toBeVisible();
    await expect(waiting.getByRole('listitem')).toHaveCount(2);
    await expect(waiting).toContainText('استلام الجرد من حسن');
    await expect(waiting).toContainText('فاتورة المخزن');
    await expect(waiting).not.toContainText('جرد الشهر اللي فات');
  });

  await test.step('Edit opens the editor, a placeholder until T4.4-06', async () => {
    await page.getByRole('button', { name: words.edit, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}\/edit$/);
    await expect(page.getByText(words.editorSoon)).toBeVisible();
  });
});
