// SPDX-License-Identifier: AGPL-3.0-only
// The prayer display of F5.6 (T5.6-05) in the browser, in both directions: the next-prayer chip of Today with its polite
// live region, Settings → Prayer & seasons «الصلاة والمواسم» (the link to the switches, a buffer written to the server,
// no accessibility error), a city change that moves the chip, and the D-038 gates. The words are written out here, not
// taken from packages/i18n, so a wrong catalog entry fails. The countdown's minutes, the screen-reader steps and Cairo's
// summer-time nights are unit tests (apps/mobile/test/next-prayer-chip.test.tsx); the calendar markers wait for the
// calendar view (T4.5-09) and are unit tests too (apps/mobile/test/prayer-markers.test.tsx).
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { prayerBufferOnServer, restartPowerSync, setReligiousFeatures } from './stack';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const WORDS = {
  ar: {
    section: 'الصلاة والمواسم',
    switchesOff:
      'المزايا الدينية مقفولة، فالقيم دي مخفية ومحفوظة زي ما هي. التشغيل من «الوقت والصلاة».',
    openSwitches: 'فتح الوقت والصلاة',
    chip: /^(الفجر|الضهر|العصر|المغرب|العشا|الجمعة) بعد /,
    reader: /^الصلاة الجاية: /,
    /** Between the prayer's time and the countdown in the chip's name. */
    beforeCountdown: '، بعد ',
    moreAsr: 'زيادة العصر',
    twentyMinutes: 'تلت ساعة',
    aswan: 'أسوان',
    selected: 'مختارة',
  },
  en: {
    section: 'Prayer & seasons',
    switchesOff:
      'The religious features are off, so these values are hidden and kept as they are. Turn them on in Time & prayer.',
    openSwitches: 'Open Time & prayer',
    chip: /^(Fajr|Dhuhr|Asr|Maghrib|Isha|Jumu'ah) in /,
    reader: /^Next prayer: /,
    /** Between the prayer's time and the countdown in the chip's name. */
    beforeCountdown: ', in ',
    moreAsr: 'More Asr',
    twentyMinutes: '20 minutes',
    aswan: 'Aswan',
    selected: 'Selected',
  },
} as const;

// A fresh sync service for this spec: specs that read synced rows after a reload need it on WebKit (#228, #231).
test.beforeAll(restartPowerSync);

/** Opens `path` and waits until the device has every change of the server, so a row read after it is the new one. */
async function openSynced(page: Page, words: Words, path: string) {
  await page.goto(path);
  await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
    timeout: 30_000,
  });
}

test('[T5.6-05] the next-prayer chip and Settings → Prayer & seasons', async ({
  page,
  words,
  language,
}) => {
  test.slow();
  const own = WORDS[language];
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const chip = page.getByTestId('next-prayer-chip');
  const section = page.getByTestId('settings-section-prayer');

  await test.step('[F5.6-AC5] unanswered religious features are off: no chip, and the values are hidden', async () => {
    await openSynced(page, words, '/today');
    await expect(page.getByTestId('screen-today')).toBeVisible();
    await expect(chip).toHaveCount(0);
    await page.goto('/settings/prayer');
    await expect(section.getByRole('heading', { name: own.section, exact: true })).toBeVisible();
    await expect(section.getByTestId('prayer-switches-state')).toHaveText(own.switchesOff);
    await expect(section.getByTestId('prayer-buffers')).toHaveCount(0);
  });

  await setReligiousFeatures(email, { enabled: true });

  await test.step('turned on, Today has the next prayer and the time left', async () => {
    await openSynced(page, words, '/today');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText(own.chip);
    await expect(chip).toHaveAccessibleName(own.reader);
    // The countdown is said in a polite live region, not by the chip that changes every minute.
    await expect(page.getByTestId('next-prayer-live')).toHaveAttribute('aria-live', 'polite');
    await expect(chip).not.toHaveAttribute('aria-live', /.+/);
  });

  await test.step('the page links to the switches and keeps a buffer', async () => {
    await page.goto('/settings/prayer');
    await expect(section.getByTestId('prayer-buffers')).toBeVisible();
    await section.getByRole('button', { name: own.moreAsr, exact: true }).click();
    await expect(section.getByTestId('prayer-buffer-asr-value')).toHaveText(own.twentyMinutes);
    await expect.poll(() => prayerBufferOnServer(email, 'asr')).toBe('20');

    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="settings-section-prayer"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);

    await section.getByRole('button', { name: own.openSwitches, exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/time$/);
  });

  await test.step("a city change moves Today's chip", async () => {
    // The prayer and its time, without the countdown, which changes every minute whatever the city.
    const prayerAndTime = async () => {
      const label = (await chip.getAttribute('aria-label')) ?? '';
      expect(label).toContain(own.beforeCountdown);
      return label.split(own.beforeCountdown)[0];
    };
    await page.goto('/today');
    await expect(chip).toBeVisible();
    const inCairo = await prayerAndTime();
    await page.goto('/settings/prayer');
    await section.getByTestId('city-search').fill(own.aswan);
    await section.getByTestId('city-eg-aswan').click();
    await expect(section.getByTestId('city-eg-aswan')).toContainText(own.selected);
    await openSynced(page, words, '/today');
    // Aswan's prayers are well before Cairo's (same zone): the time in the chip's name is another one.
    await expect(chip).toBeVisible();
    await expect.poll(prayerAndTime).not.toBe(inCairo);
  });

  await test.step('[F5.6-AC5] only features.prayer_display off hides the chip', async () => {
    await setReligiousFeatures(email, { enabled: true, features: { prayer_display: false } });
    await openSynced(page, words, '/today');
    await expect(chip).toHaveCount(0);
  });
});
