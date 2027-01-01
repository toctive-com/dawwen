// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet (E1 F1.3, T1.3-01) in the browser, in both directions: the "+" of Today and Inbox, the link
// /capture/text, a paragraph per direction, the two modes and the external toggle, that closing keeps the text, and Save
// in both modes (T1.3-04). Offline then sync is quick-capture-sync.spec.ts, the layout by width and direction
// quick-capture-layout.spec.ts (T1.3-09). The sheet's own cases are in
// test/quick-capture.test.tsx.
import { expect, test } from './fixtures';
import { restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

test('[F1.3-AC6] quick capture opens from Today, Inbox and its link, and each paragraph takes its own direction', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const sheet = page.getByRole('dialog', { name: words.quickCapture });
  const field = sheet.getByRole('textbox', { name: words.thought });

  await test.step('the "+" of Today opens the sheet, in AI mode', async () => {
    // Each tab keeps its own stack, so the "+" of another tab may be in the page too, hidden.
    await page
      .getByTestId('screen-today')
      .getByRole('button', { name: words.quickCapture })
      .click();
    await expect(sheet).toBeVisible();
    // Not `toBeFocused`: where the focus lands first depends on the modal's focus trap and the engine.
    await expect(field).toBeEditable();
    await expect(sheet.getByRole('radio', { name: words.understandIt })).toBeChecked();
    await expect(sheet.getByRole('radio', { name: words.justANote })).not.toBeChecked();
    await expect(sheet.getByText(words.external)).toBeVisible();
  });

  await test.step('an English and an Arabic paragraph each start on their own side', async () => {
    await field.fill('Call the supplier #office !2\nكلم المورد بكرة');
    await expect(field).toHaveAttribute('dir', 'auto');
    expect(await field.evaluate((element) => getComputedStyle(element).unicodeBidi)).toBe(
      'plaintext',
    );
    // In the chips: WebKit also puts the typed text inside the textarea, where `getByText` would find it too.
    await expect(sheet.getByTestId('quick-capture-tokens').getByText('#office')).toBeVisible();
  });

  await test.step('closing keeps the text', async () => {
    await expect(sheet.getByRole('button', { name: words.save })).toBeEnabled();
    await sheet.getByRole('button', { name: words.close }).click();
    await expect(sheet).toBeHidden();
    await page
      .getByRole('navigation', { name: words.navigation })
      .getByRole('link', { name: words.inbox })
      .click();
    await page
      .getByTestId('screen-inbox')
      .getByRole('button', { name: words.quickCapture })
      .click();
    await expect(field).toHaveValue('Call the supplier #office !2\nكلم المورد بكرة');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  await test.step('the link /capture/text opens the sheet over Today', async () => {
    await page.goto('/capture/text');
    await expect(page).toHaveURL(/\/today$/);
    await expect(sheet).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  });
});

test('[F1.3-AC2] Save writes a capture in AI mode, and a note in plain mode that Undo takes back', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const sheet = page.getByRole('dialog', { name: words.quickCapture });
  const field = sheet.getByRole('textbox', { name: words.thought });
  const toast = page.getByTestId('toast');
  const open = async () => {
    await page
      .getByTestId('screen-today')
      .getByRole('button', { name: words.quickCapture })
      .click();
    await expect(sheet).toBeVisible();
  };

  await test.step('AI mode: Save sends the text to be understood, and empties the sheet', async () => {
    await open();
    await field.fill('ana lazem a3mel follow up m3 7assan #مورّدين !1');
    await sheet.getByRole('button', { name: words.save }).click();
    await expect(sheet).toBeHidden();
    // Online it is understood soon; a slow sync may still count the device offline.
    await expect(toast).toContainText(new RegExp(`${words.saved}|${words.savedOffline}`));
    await open();
    await expect(field).toHaveValue('');
  });

  await test.step('plain mode: Mod+Enter saves a note at once, and Undo takes it back', async () => {
    await sheet.getByRole('radio', { name: words.justANote }).click();
    await field.fill('اشتري ورق طباعة #مكتب !2');
    // A note needs its workspace: Personal, once the first sync has brought it.
    await expect(sheet.getByRole('button', { name: words.save })).toBeEnabled();
    await field.press('ControlOrMeta+Enter');
    await expect(sheet).toBeHidden();
    await expect(toast).toContainText(words.savedNote);
    await toast.getByRole('button', { name: words.undo }).click();
    await expect(toast).toContainText(words.undoneNote);
  });
});
