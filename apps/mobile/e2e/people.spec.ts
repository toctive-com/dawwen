// SPDX-License-Identifier: AGPL-3.0-only
// People (E4 F4.4, T4.4-05 and T4.4-06) in the browser, in both directions: the registered empty state, then the
// directory as PowerSync brings it, searched by any spelling of a name, filtered, and a person page with what waits on
// him; and the editor: a person made, with a wrong number kept in the notes, corrected, called, and deleted. The
// screens' own cases are in test/people.test.tsx and test/person-editor.test.tsx; the joins in
// test/people-directory.test.ts.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { addPeople, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const HASSAN = 'حسن المخزن';

/**
 * The name field of the editor, by role and the exact name: a label alone also matches by part, and "Name" is part of
 * the "Names" button of the person page, which can be the only match while the editor loads.
 */
const nameField = (page: Page, words: Words) =>
  page.getByRole('textbox', { name: words.personName, exact: true });
const KARIM = 'كريم الألوميتال';

test('[F4.4-AC9] [F4.4-AC5] People: empty state, search in every spelling, filters and the person page', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const sidebar = page.getByRole('navigation', { name: words.navigation, exact: true });

  await test.step('with nobody yet, People shows its empty state, and "add a person" opens the editor', async () => {
    await sidebar.getByRole('link', { name: words.people, exact: true }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByText(words.peopleEmpty)).toBeVisible();
    await page.getByRole('button', { name: words.addPerson, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/new$/);
    await expect(nameField(page, words)).toBeVisible();
    await page.getByRole('button', { name: words.back, exact: true }).click();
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

  const search = page.getByRole('textbox', { name: words.searchPeople, exact: true });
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
    const supplier = page.getByRole('checkbox', { name: words.supplier, exact: true });
    await supplier.click();
    await expect(supplier).toBeChecked();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(KARIM);
    await supplier.click();

    await page.getByRole('checkbox', { name: words.waitingFilter, exact: true }).click();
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
    await expect(
      waiting.getByRole('heading', { name: words.waitingOn, exact: true }),
    ).toBeVisible();
    await expect(waiting.getByRole('listitem')).toHaveCount(2);
    await expect(waiting).toContainText('استلام الجرد من حسن');
    await expect(waiting).toContainText('فاتورة المخزن');
    await expect(waiting).not.toContainText('جرد الشهر اللي فات');
  });

  await test.step('Edit opens the editor with his fields', async () => {
    await page.getByRole('button', { name: words.edit, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}\/edit$/);
    await expect(nameField(page, words)).toHaveValue(HASSAN);
  });
});

test('[F4.4-AC2] the person editor: made offline-first, a wrong number kept, corrected, called, deleted', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const SAMIA = 'سامية الحسابات';

  await test.step('a new person is saved with one tap, and a wrong number is kept in the notes', async () => {
    await page.goto('/people/new');
    await nameField(page, words).fill(SAMIA);
    await page.getByRole('textbox', { name: words.personPhone, exact: true }).fill('12345');
    await page.getByRole('checkbox', { name: words.staff, exact: true }).click();
    await page.getByRole('button', { name: words.save, exact: true }).click();
    await expect(page.getByText(words.phoneKept)).toBeVisible();
    await expect(page.getByRole('heading', { name: words.editPerson, exact: true })).toBeVisible();
  });

  await test.step('the corrected number is saved as +20, and the page offers Call and WhatsApp', async () => {
    await page.getByRole('textbox', { name: words.personPhone, exact: true }).fill('010 1234 5678');
    await page.getByRole('button', { name: words.save, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: SAMIA, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: words.call, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: words.whatsapp, exact: true })).toBeVisible();
    await expect(page.getByTestId('section-notes')).toContainText('12345');
  });

  await test.step('WhatsApp opens wa.me with the number, in a new page', async () => {
    // WhatsApp's site is not part of the test: its page is answered here, so only the address is checked.
    await page
      .context()
      .route('https://wa.me/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>WhatsApp</title>' }),
      );
    const opened = page.context().waitForEvent('page');
    await page.getByRole('button', { name: words.whatsapp, exact: true }).click();
    const whatsapp = await opened;
    await whatsapp.waitForURL('https://wa.me/201012345678');
    await whatsapp.close();
  });

  await test.step('the names screen shows the names from the name', async () => {
    await page.getByRole('button', { name: words.names, exact: true }).click();
    await expect(page.getByRole('heading', { name: words.personNames, exact: true })).toBeVisible();
    await expect(page.getByTestId('names-own')).toContainText(SAMIA);
    await page.getByRole('button', { name: words.back, exact: true }).click();
  });

  await test.step('delete asks first, then the person is gone from the list and their link', async () => {
    const url = page.url();
    await page.getByRole('button', { name: words.edit, exact: true }).click();
    await page.getByRole('button', { name: words.delete, exact: true }).click();
    await page.getByTestId('person-delete-confirm').click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByText(words.peopleEmpty)).toBeVisible();
    await page.goto(url);
    await expect(page.getByText(words.personMissing)).toBeVisible();
  });
});
