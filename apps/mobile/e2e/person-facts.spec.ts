// SPDX-License-Identifier: AGPL-3.0-only
// The Facts section of the person page (E4 F4.4 Behavior 5, T4.4-15) in the browser, in both directions: the facts that
// the server wrote about Hassan arrive through PowerSync; the accepted one and the suggestion are shown, a suggestion
// about health never is (the filter shared with F3.6, F4.4-AC8), and a rejected or sensitive fact never reaches the
// device (02 §2.13). Deciding, editing and the confirmed sensitive fact need the online command route, which does not
// exist yet, so the section says they are coming; their screens are tested in test/person-facts.test.tsx.
import { expect, test } from './fixtures';
import { addFacts, addPeople, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const HASSAN = 'حسن المخزن';

test('[F4.4-AC8] the Facts section: accepted facts and suggestions, never a sensitive one', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addPeople(email);
  await addFacts(email);

  await test.step('Hassan’s page has the Facts section after the notes, in the page’s direction', async () => {
    await page.goto('/people');
    const rows = page.getByTestId('people-list').getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await rows.filter({ hasText: HASSAN }).getByRole('button').first().click();
    await expect(page).toHaveURL(/\/people\/[0-9a-f-]{36}$/);
    const facts = page.getByTestId('section-facts');
    await expect(
      facts.getByRole('heading', { name: words.personFacts, exact: true }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  });

  const facts = page.getByTestId('section-facts');
  await test.step('the accepted fact and the suggestion arrive through sync', async () => {
    await expect(facts.getByTestId('facts-accepted')).toContainText('بيفضّل التواصل على الإيميل');
    const suggested = facts.getByTestId('facts-suggested');
    await expect(suggested.getByText(words.factSuggestions, { exact: true })).toBeVisible();
    await expect(suggested.getByRole('listitem')).toHaveCount(1);
    await expect(suggested).toContainText('ابنه عنده امتحانات الأسبوع ده');
  });

  await test.step('a health suggestion, a rejected one and a sensitive fact are not on the page', async () => {
    for (const hidden of ['عنده سكر ومش بياكل حلويات', 'بيحب يتكلم بالليل', 'عنده ضغط']) {
      await expect(facts.getByText(hidden)).toHaveCount(0);
    }
    await expect(facts.getByTestId('facts-sensitive')).toHaveCount(0);
  });

  await test.step('until the online route exists, the section says its controls are coming', async () => {
    await expect(facts.getByText(words.factsSoon, { exact: true })).toBeVisible();
    await expect(facts.getByRole('button')).toHaveCount(0);
  });
});
