// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Accessibility & feedback (F0.9, T0.9-14) in the browser: a larger text size and high contrast change the
// page at once and stay in this browser after a reload; spoken confirmation is a setting of the account that comes back
// from the server; no accessibility error, in both directions. The rules are unit tests (apps/mobile/test/
// accessibility.test.tsx, packages/ui/test/theme-options.test.tsx).
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys: spoken confirmation needs the synced settings row.
test.beforeAll(restartPowerSync);

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    heading: 'سهولة الوصول والاستجابة',
    text: 'حجم الخط',
    largest: 'أكبر حاجة',
    contrast: 'تباين عالي',
    spoken: 'تأكيد بالصوت',
    on: 'شغّال',
    off: 'مقفول',
  },
  en: {
    heading: 'Accessibility & feedback',
    text: 'Text size',
    largest: 'Largest',
    contrast: 'High contrast',
    spoken: 'Spoken confirmation',
    on: 'On',
    off: 'Off',
  },
} as const;

const fontSizeOf = (page: Page, text: string) =>
  page
    .getByText(text, { exact: true })
    .first()
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
const colorOf = (page: Page, text: string) =>
  page
    .getByText(text, { exact: true })
    .first()
    .evaluate((element) => getComputedStyle(element).color);

test('[T0.9-14] Accessibility & feedback: text size, contrast and spoken confirmation', async ({
  page,
  words,
  language,
}) => {
  const say = WORDS[language];
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/accessibility');
  await expect(page.getByRole('heading', { name: say.heading, exact: true })).toBeVisible();
  const group = (name: string) => page.getByRole('radiogroup', { name, exact: true });

  await test.step('a larger text size changes the page at once and stays after a reload', async () => {
    const before = await fontSizeOf(page, say.text);
    await group(say.text).getByRole('radio', { name: say.largest, exact: true }).click();
    await expect.poll(() => fontSizeOf(page, say.text)).toBeGreaterThan(before * 1.4);
    await page.reload();
    await expect(
      group(say.text).getByRole('radio', { name: say.largest, exact: true }),
    ).toBeChecked();
    expect(await fontSizeOf(page, say.text)).toBeGreaterThan(before * 1.4);
  });

  await test.step('high contrast gives stronger colours and stays after a reload', async () => {
    const before = await colorOf(page, say.text);
    await group(say.contrast).getByRole('radio', { name: say.on, exact: true }).click();
    await expect.poll(() => colorOf(page, say.text)).not.toBe(before);
    await page.reload();
    await expect(
      group(say.contrast).getByRole('radio', { name: say.on, exact: true }),
    ).toBeChecked();
  });

  await test.step('spoken confirmation is saved to the account', async () => {
    const spoken = group(say.spoken);
    await expect(spoken.getByRole('radio', { name: say.off, exact: true })).toBeChecked();
    await spoken.getByRole('radio', { name: say.on, exact: true }).click();
    await expect(spoken.getByRole('radio', { name: say.on, exact: true })).toBeChecked();
    // Not in this browser's storage: it comes back from the account's settings.
    const kept = await page.evaluate(() => localStorage.getItem('dawwen.accessibility') ?? '');
    expect(kept).not.toContain('spoken');
    await page.reload();
    await expect(spoken.getByRole('radio', { name: say.on, exact: true })).toBeChecked();
  });

  await test.step('no accessibility error with the larger text and the stronger colours', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="screen-settings-section"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
