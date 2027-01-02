// SPDX-License-Identifier: AGPL-3.0-only
// Merging two people (E4 F4.4 Behavior 6, T4.4-08, F4.4-AC3) in the browser, in both directions: «حسن», made here with
// a phone, is the same person as «حسن المخزن», which sync brings with his nicknames and three items. From the page of
// «حسن», the other is found by a nickname, the fields stand side by side with the counts of what moves, and after the
// confirmation «حسن» has his items and, once the server moved them, his nicknames. One undo gives both people back, on
// the device and on the server; merged again, the server has one person with every link. The screen's own cases are in
// test/person-merge.test.tsx; the rules in test/people-merge-model.test.ts.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { addPeople, peopleOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const HASSAN = 'حسن';
const HASSAN_STORE = 'حسن المخزن';
const KARIM = 'كريم الألوميتال';

const nameField = (page: Page, words: Words) =>
  page.getByRole('textbox', { name: words.personName, exact: true });

test('[F4.4-AC3] merge two people: side by side, counts, confirm, one undo, merged again', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addPeople(email);
  let personUrl = '';

  await test.step('«حسن» is made here, with a phone', async () => {
    await page.goto('/people');
    await expect(page.getByTestId('people-list').getByRole('listitem')).toHaveCount(2);
    await page.goto('/people/new');
    await nameField(page, words).fill(HASSAN);
    await page.getByRole('textbox', { name: words.personPhone, exact: true }).fill('010 1234 5678');
    await page.getByRole('button', { name: words.save, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: HASSAN, exact: true })).toBeVisible();
    personUrl = page.url();
  });

  const openMerge = async () => {
    await page.goto(personUrl);
    await page.getByRole('button', { name: words.merge, exact: true }).click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}\/merge$/);
    await page.getByRole('textbox', { name: words.searchPeople, exact: true }).fill('7assan');
    const candidates = page.getByTestId('merge-candidates').getByRole('listitem');
    await expect(candidates).toHaveCount(1);
    await candidates.first().getByRole('button').click();
    await expect(page.getByTestId('merge-chooser')).toBeVisible();
  };

  await test.step('the other is found by a nickname; the two stand side by side with what moves', async () => {
    await openMerge();
    await expect(page.getByRole('radio', { name: HASSAN, exact: true })).toBeChecked();
    await expect(page.getByRole('radio', { name: HASSAN_STORE, exact: true })).not.toBeChecked();
    // «حسن» has the phone, «حسن المخزن» the relationship and the other spelling: those differ and are chosen here.
    await expect(page.getByTestId('merge-field-display_name')).toBeVisible();
    await expect(page.getByTestId('merge-field-name_alt')).toBeVisible();
    await expect(page.getByTestId('merge-field-phone_e164')).toHaveCount(0);
    await expect(page.getByTestId('merge-items')).toHaveText(words.mergeItemsThree);
    // «حسن المخزن» is the one new name. The server spells «حسن» as "Hassan" and "7assan" too (the pipeline variants
    // of his name, synced here), so those of the other are names he has already; «الواد حسن» is «حسن» without the
    // title.
    const names = page.getByTestId('merge-names');
    await expect(names).toContainText(HASSAN_STORE);
    for (const known of ['7assan', 'Hassan', 'الواد']) await expect(names).not.toContainText(known);
  });

  await test.step('after the confirmation «حسن» has the items, and one undo gives both back', async () => {
    await page.getByTestId('merge-start').click();
    await page.getByTestId('merge-confirm').click();
    await expect(page).toHaveURL(personUrl);
    const waiting = page.getByTestId('section-waiting');
    await expect(waiting.getByRole('listitem')).toHaveCount(2);
    // At once: the toast and its undo close after a few seconds, so the server is read afterwards.
    await page.getByTestId('toast').getByRole('button', { name: words.undo }).click();
    await expect(page.getByText(words.mergeUndone)).toBeVisible();
    await expect(waiting.getByRole('listitem')).toHaveCount(0);
    await page.goto('/people');
    await expect(page.getByTestId('people-list').getByRole('listitem')).toHaveCount(3);
    await expect
      .poll(() => peopleOnServer(email), { timeout: 15_000 })
      .toEqual([`${HASSAN} - 0 no`, `${HASSAN_STORE} Hassan 3 yes`, `${KARIM} - 0 no`]);
  });

  await test.step('merged again, the server has one «حسن» with the chosen spelling, every link and the nicknames', async () => {
    await openMerge();
    await page.getByTestId('merge-start').click();
    await page.getByTestId('merge-confirm').click();
    await expect(page).toHaveURL(personUrl);
    await expect
      .poll(() => peopleOnServer(email), { timeout: 15_000 })
      // «Hassan», the other spelling only «حسن المخزن» had, was taken by default: the patch reached the server.
      .toEqual([`${HASSAN} Hassan 3 yes`, `${KARIM} - 0 no`]);
    // The server moved the names of the other; sync brings them to the page.
    await expect(page.getByTestId('person-aliases')).toContainText(HASSAN_STORE, {
      timeout: 30_000,
    });
    await page.goto('/people');
    await expect(page.getByTestId('people-list').getByRole('listitem')).toHaveCount(2);
  });
});
