// SPDX-License-Identifier: AGPL-3.0-only
// The item screen (E4 F4.2 Behavior 8, T4.2-08) in the browser, in both directions: a link opens the item as the side
// panel of the wide window over Today, its checkbox completes and reopens it through commands that reach the server,
// a key sets the priority, and Esc closes it. The screens' own cases are in test/item-detail.test.tsx.
import { expect, test } from './fixtures';
import { addTask, itemOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const TITLE = 'اطلب offer من المورد';

test('[F4.2-AC7] [F4.2-AC10] Item: open by link, complete and reopen, a priority key, Esc', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const id = await addTask(email, TITLE);

  const panel = page.getByRole('dialog', { name: words.itemDetails });
  await test.step('a link opens the item as the side panel, over Today', async () => {
    await page.goto(`/i/${id}`);
    await expect(page).toHaveURL(new RegExp(`/i/${id}$`));
    await expect(panel.getByRole('heading', { name: TITLE })).toBeVisible();
    await expect(page.getByTestId('item-panel')).toBeVisible();
    // The page behind it is Today, in the direction of the language.
    await expect(page.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
    await expect(panel.getByTestId('chip-status')).toHaveText(words.statusTodo);
    await expect(panel.getByTestId('chip-priority')).toHaveText(words.priorityHigh);
  });

  await test.step('the checkbox completes the task, and the server has it done', async () => {
    const complete = panel.getByRole('checkbox', { name: words.itemComplete(TITLE) });
    await expect(complete).not.toBeChecked();
    await complete.click();
    const reopen = panel.getByRole('checkbox', { name: words.itemReopen(TITLE) });
    await expect(reopen).toBeChecked();
    await expect(panel.getByTestId('item-done-at')).toBeVisible();
    await expect.poll(() => itemOnServer(id)).toBe('done 2 done');
  });

  await test.step('it reopens as to do, without a completion moment', async () => {
    await panel.getByRole('checkbox', { name: words.itemReopen(TITLE) }).click();
    await expect(
      panel.getByRole('checkbox', { name: words.itemComplete(TITLE) }),
    ).not.toBeChecked();
    await expect(panel.getByTestId('chip-status')).toHaveText(words.statusTodo);
    await expect.poll(() => itemOnServer(id)).toBe('todo 2 open');
  });

  await test.step('the status chip moves it on; the key 1 makes it urgent', async () => {
    await panel.getByTestId('chip-status').click();
    await page.getByRole('menuitemradio', { name: words.statusInProgress }).click();
    await expect(panel.getByTestId('chip-status')).toHaveText(words.statusInProgress);
    // The menu has gone and the focus is back in the page: the keys are the screen's again.
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.keyboard.press('Digit1');
    await expect(panel.getByTestId('chip-priority')).toHaveText(words.priorityUrgent);
    await expect.poll(() => itemOnServer(id)).toBe('in_progress 1 open');
  });

  await test.step('Esc closes it, and the link was opened cold, so Today stays', async () => {
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(/\/today$/);
  });

  // A new page load right after the writes above: in WebKit it once waited behind the compilation of the earlier pages'
  // SQLite (`launchOptions` of webkit in playwright.config.ts), and the screen had no database to look in within 5 s.
  await test.step('after the writes, a link to an item that is not here says so', async () => {
    await page.goto('/i/01900000-0000-7000-8000-00000000dead');
    await expect(page.getByText(words.itemMissing)).toBeVisible();
  });
});

// A link as the first page after sign-in, before the device has synced anything. The item screen answers within
// MISSING_GRACE_MS once the database is open (test/item-model.test.ts).
test('[F4.2-AC7] Item: a link to an item that is not here says so', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page.goto('/i/01900000-0000-7000-8000-00000000dead');
  await expect(page.getByText(words.itemMissing)).toBeVisible();
});
