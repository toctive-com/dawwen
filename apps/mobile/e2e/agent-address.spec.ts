// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Assistant → form of address and grammatical gender (E0 F0.9, T0.9-15) in the browser, against the real API
// and PowerSync: a fresh owner reads «إنت» and no gender (never seeded, D-101), and the choices reach the server, come
// back after a reload and change the app's own gendered wording. The rules are unit tests
// (apps/mobile/test/agent-address.test.tsx).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { addressOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys: the choices need the synced settings row.
test.beforeAll(restartPowerSync);

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    heading: 'المساعد',
    form: 'طريقة الخطاب',
    entaNeutral: '«إنت/إنتي» (غير رسمي)',
    entaFemale: '«إنتي» (غير رسمي)',
    hadretak: '«حضرتك» (رسمي)',
    gender: 'صيغة التذكير والتأنيث',
    female: 'مؤنّث',
    unset: 'من غير تحديد (صياغة محايدة)',
  },
  en: {
    heading: 'Assistant',
    form: 'Form of address',
    entaNeutral: 'Informal (“enta”)',
    entaFemale: 'Informal (“enta”)',
    hadretak: 'Formal (“hadretak”)',
    gender: 'Grammatical gender',
    female: 'Feminine',
    unset: 'Not set (neutral wording)',
  },
} as const;

test('[T0.9-15] Assistant: form of address and grammatical gender are saved to the account', async ({
  page,
  words,
  language,
}) => {
  const say = WORDS[language];
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page.goto('/settings/agent');
  await expect(page.getByRole('heading', { name: say.heading, exact: true })).toBeVisible();
  const radio = (group: string, name: string) =>
    page
      .getByRole('radiogroup', { name: group, exact: true })
      .getByRole('radio', { name, exact: true });

  await test.step('a fresh account: «إنت», and no gender, so the wording is neutral', async () => {
    await expect(radio(say.form, say.entaNeutral)).toBeChecked();
    await expect(radio(say.gender, say.unset)).toBeChecked();
    expect(await addressOnServer(email)).toBe('-|-');
  });

  await test.step('«حضرتك» and feminine reach the server and come back after a reload', async () => {
    await radio(say.form, say.hadretak).click();
    await radio(say.gender, say.female).click();
    await expect(radio(say.form, say.hadretak)).toBeChecked();
    // The app's own wording follows the gender at once: the informal form now reads «إنتي».
    await expect(radio(say.form, say.entaFemale)).not.toBeChecked();
    await expect(radio(say.gender, say.female)).toBeChecked();
    // As in sync.spec.ts: the page goes away once nothing waits, not in the middle of its sync.
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await expect.poll(() => addressOnServer(email)).toBe('hadretak|f');
    await page.reload();
    await expect(radio(say.form, say.hadretak)).toBeChecked();
    await expect(radio(say.gender, say.female)).toBeChecked();
  });

  await test.step('unset goes back to no gender on the server', async () => {
    await radio(say.gender, say.unset).click();
    await expect(radio(say.gender, say.unset)).toBeChecked();
    await expect.poll(() => addressOnServer(email)).toBe('hadretak|-');
  });

  await test.step('no accessibility error', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="screen-settings-section"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
