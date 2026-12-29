// SPDX-License-Identifier: AGPL-3.0-only
// Every screen without an account, in both pseudo-locales (docs/i18n.md "Find untranslated text"): a picture of each for
// people to look at, and the checks a machine can make. On the product screens all text must come from the catalogs; the
// pages for development show sample data, so there only the catalog warnings count.
import { expect, type Page, test } from '@playwright/test';

const PRODUCT = ['/sign-in', '/auth/verify'];
const DEVELOPMENT = [
  '/dev/components',
  '/dev/tokens',
  '/dev/typography',
  '/dev/language',
  '/dev/layout',
  '/dev/calendar',
];

/** What a message of the catalogs looks like in each pseudo-locale (packages/i18n/src/pseudo.ts). */
const MARKED: Record<string, RegExp> = {
  'en-XA': /\[[^\]]*·+\]/,
  'ar-XB': /\u202e/,
};

/** The text of every visible text node that has a letter in it. */
const visibleTexts = (page: Page) =>
  page.evaluate(() => {
    const texts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent ?? '';
      const parent = node.parentElement;
      if (!parent || !/\p{L}/u.test(text)) continue;
      const style = getComputedStyle(parent);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        !parent.getClientRects().length
      )
        continue;
      texts.push(text);
    }
    return texts;
  });

for (const route of [...PRODUCT, ...DEVELOPMENT]) {
  test(`${route} in the pseudo-locale`, async ({ page }, testInfo) => {
    const pseudo = testInfo.project.name;
    const problems: string[] = [];
    // A key that is missing from a catalog, or a message that does not format (createAppI18n of src/i18n.tsx).
    page.on('console', (message) => {
      if (/^Message \S+ is /.test(message.text())) problems.push(message.text());
    });
    await page.goto(route);
    await expect(page.locator('html')).toHaveAttribute('dir', pseudo === 'ar-XB' ? 'rtl' : 'ltr');
    const marked = MARKED[pseudo] ?? /^$/;
    // Rendered: a product screen shows a message, a page for development at least some text.
    if (PRODUCT.includes(route)) await expect(page.getByText(marked).first()).toBeVisible();
    else await expect(page.locator('body')).toContainText(/\p{L}/u);
    await page.evaluate(() => document.fonts.ready);
    const name = route.slice(1).replaceAll('/', '-');
    await page.screenshot({
      path: `build/pseudo-screens/${pseudo}/${name}.png`,
      fullPage: true,
    });
    if (PRODUCT.includes(route)) {
      const plain = (await visibleTexts(page)).filter((text) => !marked.test(text));
      expect(plain, 'text that is not from the catalogs').toEqual([]);
    }
    expect(problems).toEqual([]);
  });
}
