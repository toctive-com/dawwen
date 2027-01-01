// SPDX-License-Identifier: AGPL-3.0-only
// Quick capture offline, then sync (E1 F1.3, T1.3-09): what the sheet saves with no connection waits on the device and
// reaches the server once it is back, in AI mode (a text capture, `raw_text` verbatim with its tokens) and in plain
// mode (a note whose typed tag and priority are locked). Offline is PowerSync stopped (`losePowerSync`, as in
// sync-status.spec.ts) and the upload route refused, so nothing leaves the page before the connection returns. What the
// pipeline files from the capture (tag, priority and their locks on the filed task, F1.3-AC1) is F2.3's extract and file
// stages, not built yet; this spec asserts the device-to-server half.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { losePowerSync, notesOnServer, restartPowerSync, textCapturesOnServer } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const indicator = (page: Page) => page.getByTestId('sync-status');

/** The first sync is done: the Personal workspace a note needs is on the device. */
async function signedInAndSynced(page: Page, words: Words, email: string): Promise<void> {
  await signInByCode(page, words, email);
  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
}

/** No connection: PowerSync is gone and every upload fails, as with no network at all. */
async function goOffline(page: Page, words: Words): Promise<{ reconnect: () => Promise<void> }> {
  await page.route('**/v1/sync/upload', (route) => route.abort('internetdisconnected'));
  const connection = await losePowerSync();
  const reconnect = async () => {
    await page.unroute('**/v1/sync/upload');
    await connection.reconnect();
  };
  // PowerSync must come back even when the page never says it is offline, or every later test fails.
  try {
    await expect(indicator(page)).toHaveAccessibleName(words.offline, { timeout: 30_000 });
  } catch (error) {
    await reconnect();
    throw error;
  }
  return { reconnect };
}

async function openSheet(page: Page, words: Words) {
  await page.getByTestId('screen-today').getByRole('button', { name: words.quickCapture }).click();
  const sheet = page.getByRole('dialog', { name: words.quickCapture });
  await expect(sheet).toBeVisible();
  return { sheet, field: sheet.getByRole('textbox', { name: words.thought }) };
}

/** The count of commands that wait to upload, from the details of the indicator. */
async function expectWaiting(page: Page, words: Words, count: RegExp): Promise<void> {
  await indicator(page).click();
  const details = page.getByRole('dialog', { name: words.syncTitle });
  await expect(details.getByTestId('sync-detail-pending')).toContainText(count);
  await page.keyboard.press('Escape');
  await expect(details).toBeHidden();
}

test('[F1.3-AC1] a capture saved offline in AI mode waits on the device and reaches the server after reconnect', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signedInAndSynced(page, words, email);
  const text = 'اشتري ورق طباعة #مكتب !2';

  const connection = await goOffline(page, words);
  try {
    const { sheet, field } = await openSheet(page, words);
    await expect(sheet.getByRole('radio', { name: words.understandIt })).toBeChecked();
    await field.fill(text);
    await expect(sheet.getByTestId('quick-capture-tokens').getByText('#مكتب')).toBeVisible();
    await sheet.getByRole('button', { name: words.save }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('toast')).toContainText(words.savedOffline);
    // One command waits on the device; the server has nothing yet.
    await expectWaiting(page, words, /[1١]/);
    expect(await textCapturesOnServer(email)).toEqual([]);
  } finally {
    await connection.reconnect();
  }

  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
  // The text as typed, tokens and all (F1.3 "Inline tokens": they are stripped from the title, kept in `raw_text`); the
  // server owns `upload_state` and `provenance` (F1.2-AC7, D-027).
  await expect
    .poll(() => textCapturesOnServer(email), { timeout: 30_000 })
    .toEqual([
      {
        source: 'app_text',
        kind: 'text',
        upload_state: 'stored',
        provenance: 'self',
        raw_text: text,
        external: [],
      },
    ]);
  await expectWaiting(page, words, /[0٠]/);
});

test('[F1.3-AC2] a plain note saved offline syncs with its typed tag and priority locked', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signedInAndSynced(page, words, email);

  const connection = await goOffline(page, words);
  try {
    const { sheet, field } = await openSheet(page, words);
    await sheet.getByRole('radio', { name: words.justANote }).click();
    await field.fill('اشتري ورق طباعة #مكتب !2');
    await expect(sheet.getByRole('button', { name: words.save })).toBeEnabled();
    await field.press('ControlOrMeta+Enter');
    await expect(sheet).toBeHidden();
    // A note is made at once, offline too: no AI, no wait.
    await expect(page.getByTestId('toast')).toContainText(words.savedNote);
    await expectWaiting(page, words, /[1-9١-٩]/);
    expect(await notesOnServer(email)).toEqual([]);
  } finally {
    await connection.reconnect();
  }

  await expect(indicator(page)).toHaveAccessibleName(words.synced, { timeout: 30_000 });
  // The tokens leave the title and become the note's fields, each locked so no pipeline or agent changes it (02 §3.4
  // rule 6). A note is the owner's own, filed by hand.
  await expect
    .poll(() => notesOnServer(email), { timeout: 30_000 })
    .toEqual([
      {
        title: 'اشتري ورق طباعة',
        priority: 2,
        filing_state: 'manual',
        provenance: 'user',
        tags: ['مكتب'],
        locked: ['priority', 'tags'],
      },
    ]);
});

test('with "someone else\'s words" on, the capture reaches the server as external content (D-027)', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signedInAndSynced(page, words, email);
  const pasted = 'كريم: الشحنة هتوصل الخميس الصبح، ابعتلي رقم المخزن';

  const { sheet, field } = await openSheet(page, words);
  await field.fill(pasted);
  await sheet.getByRole('checkbox', { name: words.external }).click();
  await expect(sheet.getByRole('checkbox', { name: words.external })).toBeChecked();
  await sheet.getByRole('button', { name: words.save }).click();
  await expect(sheet).toBeHidden();

  // In a part of someone else's words, not in `raw_text`, and the server derives `provenance='external'` from it
  // (D-027). The WhatsApp-header detection that turns the toggle on by itself is T1.3-07.
  await expect
    .poll(() => textCapturesOnServer(email), { timeout: 30_000 })
    .toEqual([
      {
        source: 'app_text',
        kind: 'text',
        upload_state: 'stored',
        provenance: 'external',
        raw_text: null,
        external: [pasted],
      },
    ]);
});
