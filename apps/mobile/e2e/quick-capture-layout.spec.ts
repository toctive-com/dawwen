// SPDX-License-Identifier: AGPL-3.0-only
// The quick-capture sheet's layout in both directions, at a phone and a tablet width (E1 F1.3 Tests: "visual RTL/LTR
// test of the sheet at phone and tablet widths", D-100; T1.3-09). The pixel pictures of this repository are the
// component gallery's (packages/ui/stories, one engine, no server); the sheet is a screen of the app, which needs the
// stack, and its pictures would differ per engine and font set. So this spec asserts what the pictures would show: the
// sheet from the bottom edge and full width on a phone, centred and at most 560 wide on a tablet, its bar mirrored by
// the language, and each paragraph on its own side. It attaches a screenshot of each view to the report for review.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 820, height: 1180 };
/** `Sheet` of packages/ui, when `isCentred` (F1.3 Behavior, D-100). */
const CENTRED_MAX = 560;

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error('Not on the page');
  return { ...found, centre: found.x + found.width / 2, bottom: found.y + found.height };
}

async function openSheet(page: Page, words: Words) {
  await page.goto('/capture/text');
  const sheet = page.getByRole('dialog', { name: words.quickCapture });
  await expect(sheet).toBeVisible();
  const parts = {
    sheet,
    field: sheet.getByRole('textbox', { name: words.thought }),
    title: sheet.getByRole('heading', { name: words.quickCapture }),
    close: sheet.getByRole('button', { name: words.close }),
    save: sheet.getByRole('button', { name: words.save }),
  };
  // The panel comes up from below; measure it where it stops.
  await expect(async () => {
    const before = await box(parts.save);
    await page.waitForTimeout(100);
    expect((await box(parts.save)).y).toBe(before.y);
  }).toPass();
  return parts;
}

/** The bar follows the language: the title at the start, Close at the end. */
async function expectMirrored(
  parts: { title: Locator; close: Locator; field: Locator },
  dir: 'rtl' | 'ltr',
) {
  const [title, close, field] = await Promise.all([
    box(parts.title),
    box(parts.close),
    box(parts.field),
  ]);
  if (dir === 'rtl') {
    expect(close.centre).toBeLessThan(field.centre);
    expect(title.centre).toBeGreaterThan(close.centre);
  } else {
    expect(close.centre).toBeGreaterThan(field.centre);
    expect(title.centre).toBeLessThan(close.centre);
  }
}

test('[F1.3-AC6] on a phone the sheet comes from the bottom edge, full width, mirrored by the language', async ({
  page,
  words,
  language,
}, testInfo) => {
  await page.setViewportSize(PHONE);
  await signInByCode(page, words, await newOwner(language));
  const parts = await openSheet(page, words);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);

  const field = await box(parts.field);
  const save = await box(parts.save);
  // The field takes the width of the window less the sheet's padding; Save sits on the bottom edge.
  expect(field.width).toBeGreaterThan(PHONE.width * 0.8);
  expect(Math.abs(field.centre - PHONE.width / 2)).toBeLessThan(8);
  expect(save.bottom).toBeGreaterThan(PHONE.height - 120);
  await expectMirrored(parts, words.dir);

  // An English line and an Arabic line each start on their own side, whatever the language of the app.
  await parts.field.fill('Call the supplier\nكلم المورد بكرة');
  expect(await parts.field.evaluate((element) => getComputedStyle(element).unicodeBidi)).toBe(
    'plaintext',
  );
  await testInfo.attach(`quick-capture-phone-${language}`, {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
});

test('[F1.3-AC6] on a tablet the sheet is centred and at most 560 wide, and keeps its text when the window narrows', async ({
  page,
  words,
  language,
}, testInfo) => {
  await page.setViewportSize(TABLET);
  await signInByCode(page, words, await newOwner(language));
  const parts = await openSheet(page, words);

  const field = await box(parts.field);
  const save = await box(parts.save);
  expect(field.width).toBeLessThanOrEqual(CENTRED_MAX);
  expect(Math.abs(field.centre - TABLET.width / 2)).toBeLessThan(8);
  // In the middle of the window, not on its bottom edge.
  expect(save.bottom).toBeLessThan(TABLET.height - 100);
  await expectMirrored(parts, words.dir);
  const text = 'كلم المورد بكرة #مكتب\nSend the invoice !2';
  await parts.field.fill(text);
  await testInfo.attach(`quick-capture-tablet-${language}`, {
    body: await page.screenshot(),
    contentType: 'image/png',
  });

  // D-100: a window that narrows (split view, rotation) turns it into the phone's sheet with the same text.
  await page.setViewportSize(PHONE);
  await expect(parts.field).toHaveValue(text);
  await expect
    .poll(async () => (await box(parts.save)).bottom, { timeout: 5_000 })
    .toBeGreaterThan(PHONE.height - 120);
  await expectMirrored(parts, words.dir);
});
