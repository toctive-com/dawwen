// SPDX-License-Identifier: AGPL-3.0-only
// The date chip and its editor in a browser (F2.4 Behavior 6, T2.4-11), on the `OpenDateEditor` story: Saturday
// 9 January 2027, 10:00 in Cairo. The app screens that use it get their own E2E in T2.4-12.
import { expect, type Page, test } from '@playwright/test';

const open = async (page: Page, locale: 'ar' | 'en', width: number) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(
    `/iframe.html?id=dates--open-date-editor&viewMode=story&globals=locale:${locale};theme:light`,
  );
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
};

test('[F2.4-AC4] a phone: «بعد الضهر» puts 12:32 on the chip, RTL, with the week from Saturday', async ({
  page,
}) => {
  await open(page, 'ar', 390);
  const chip = page.getByRole('button', { name: /^ميعاد التسليم، من غير ميعاد$/ });
  await chip.click();
  const sheet = page.getByRole('dialog', { name: 'ميعاد التسليم' });
  await expect(sheet).toBeVisible();
  // D-036: Saturday first, at the start (the right) of the row in Arabic.
  const headers = sheet.getByRole('columnheader');
  await expect(headers.first()).toHaveAttribute('aria-label', 'السبت');
  const first = await headers.first().boundingBox();
  const last = await headers.last().boundingBox();
  expect(first && last && first.x > last.x).toBe(true);
  // The Hijri line of the month is under its Gregorian name.
  await expect(sheet.getByText('رجب 1448 هـ', { exact: false }).first()).toBeVisible();

  await sheet.getByRole('checkbox', { name: 'بعد الضهر' }).click();
  await expect(sheet.getByRole('checkbox', { name: 'بعد الضهر' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await sheet.getByRole('button', { name: 'تم' }).click();
  await expect(
    page.getByRole('button', { name: /^ميعاد التسليم، السبت، 9 يناير 12:32 م · بعد الضهر، / }),
  ).toBeVisible();
});

test('the keyboard follows the eye in Arabic: ← is the next day, and Esc keeps the old date', async ({
  page,
}) => {
  await open(page, 'ar', 390);
  await page.getByRole('button', { name: /^ميعاد التسليم، / }).click();
  const sheet = page.getByRole('dialog', { name: 'ميعاد التسليم' });
  await sheet.getByRole('gridcell', { selected: true }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(sheet.getByRole('gridcell', { selected: true })).toHaveAttribute(
    'aria-label',
    /^الأحد، 10 يناير 2027/,
  );
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /^ميعاد التسليم، من غير ميعاد$/ })).toBeVisible();

  await page.getByRole('button', { name: /^ميعاد التسليم، / }).click();
  await sheet.getByRole('gridcell', { name: /^الأحد، 10 يناير 2027/ }).click();
  await sheet.getByRole('button', { name: 'تم' }).click();
  // A near day without a phrase says its word.
  await expect(
    page.getByRole('button', { name: /^ميعاد التسليم، الأحد، 10 يناير · بكرة، / }),
  ).toBeVisible();
});

test('[D-100] a wide window: a popover at the chip, in English, with a time added', async ({
  page,
}) => {
  await open(page, 'en', 1024);
  await page.getByRole('button', { name: /^Due date, / }).click();
  const panel = page.getByRole('dialog', { name: 'Due date' });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('columnheader').first()).toHaveAttribute('aria-label', 'Saturday');
  await panel.getByRole('checkbox', { name: 'End of the week' }).click();
  await panel.getByRole('button', { name: 'Add time' }).click();
  await expect(panel.getByRole('spinbutton', { name: 'Hour' })).toHaveAttribute(
    'aria-valuetext',
    '9:00 AM',
  );
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.getByRole('button', {
      name: /^Due date, Friday, January 15, 9:00 AM, Shaʻban 7, 1448 AH$/,
    }),
  ).toBeVisible();
  // The time made it a day of its own, not «End of the week»; Clear takes it away.
  await page.getByRole('button', { name: /^Due date, Friday/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Clear date' }).click();
  await expect(page.getByRole('button', { name: 'Due date, No date' })).toBeVisible();
});
