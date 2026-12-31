// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Language & region (F0.9, T0.9-02) in the browser, against the real API and PowerSync: a browser in Dubai
// is asked «إنت مسافر؟» once, keeps Cairo, and the choices of the section reach the server. The rules of the question
// and of each control are unit tests (apps/mobile/test/language-region.test.tsx).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { regionOnServer } from './stack';
import { newOwner, openSettings, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// A device away from the owner's zone (Cairo, the default of a fresh owner).
test.use({ timezoneId: 'Asia/Dubai' });

test('[T0.9-02] Language & region: the travel question, numerals, week start, day boundary and zone', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const question = page.getByRole('dialog', { name: words.travelTitle });

  await test.step('the device in Dubai is asked, and keeping Cairo is remembered', async () => {
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: words.travelKeep, exact: true }).click();
    await expect(question).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
    await expect(question).toBeHidden();
    expect(await regionOnServer(email)).toMatch(/^Africa\/Cairo\|latn\|/);
  });

  await test.step('the choices of the section reach the server', async () => {
    await openSettings(page, words, 'language');
    await page.getByRole('radio', { name: words.numeralsArab, exact: true }).click();
    await page.getByRole('radio', { name: words.weekSunday, exact: true }).click();
    await page.getByRole('radio', { name: words.rolloverMidnight, exact: true }).click();
    await expect(
      page.getByRole('radio', { name: words.rolloverMidnight, exact: true }),
    ).toBeChecked();
    await expect.poll(() => regionOnServer(email)).toBe('Africa/Cairo|arab|0|midnight');

    // The zone of the device is offered, and taken only when asked.
    await page.getByRole('button', { name: words.useDeviceZone, exact: true }).click();
    await expect(page.getByTestId('time-zone-value')).toContainText('Dubai');
    await expect.poll(() => regionOnServer(email)).toBe('Asia/Dubai|arab|0|midnight');
    await expect(question).toBeHidden();
  });

  await test.step('the section has no accessibility error', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="settings-section-language"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
