// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Language & region (F0.9, T0.9-02) in the browser, against the real API and PowerSync: a browser in Dubai
// settles there on its first run without a question, is asked «إنت مسافر؟» once its own zone moves, and the choices of
// the section reach the server. The rules of the question and of each control are unit tests
// (apps/mobile/test/language-region.test.tsx).
import type { Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { regionOnServer, restartPowerSync } from './stack';
import { newOwner, openSettings, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// `freshApi` gives the API new keys, which PowerSync reads only now and then: without a restart no row reaches the page,
// and `settings.update` has nothing to change (as in sync.spec.ts and people.spec.ts).
test.beforeAll(restartPowerSync);

// A device away from the owner's zone (Cairo, the default of a fresh owner).
test.use({ timezoneId: 'Asia/Dubai' });

const MOVED_ZONE = 'dawwen.e2e.device-zone';

/**
 * Moves the device to `zone` and brings the app to the front, as on a device that has just landed there: the app reads
 * its zone again whenever it comes to the front (`useDeviceZone`). The zone of a context is fixed once it is open, and
 * Chromium refuses a second DevTools override over Playwright's own, so the page's formatters without a zone of their
 * own take this one instead. Kept for the tab's session, reloads included.
 *
 * No reload: in WebKit each new page load recompiles SQLite, and the third load of this walk once opened no
 * database within 5 s (no sync token was asked for), which is not what this checks.
 */
async function moveDevice(page: Page, zone: string): Promise<void> {
  await page.evaluate(
    ({ key, value }) => {
      sessionStorage.setItem(key, value);
      // react-native-web's AppState reports `active` on this event while the page is visible.
      document.dispatchEvent(new Event('visibilitychange'));
    },
    { key: MOVED_ZONE, value: zone },
  );
}

test('[T0.9-02] Language & region: the travel question, numerals, week start, day boundary and zone', async ({
  page,
  words,
  language,
}) => {
  await page.addInitScript((key) => {
    // Every formatter without a zone of its own is made in the zone the device was moved to, read at each call so that
    // a move needs no reload; with `new` or without, like the original.
    const inZone = (args: unknown[]) => {
      const [locales, options] = args as [
        string | undefined,
        Intl.DateTimeFormatOptions | undefined,
      ];
      const zone = sessionStorage.getItem(key);
      return [
        locales,
        zone && !options?.timeZone ? { ...options, timeZone: zone } : options,
      ] as const;
    };
    Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
      construct: (target, args) => new target(...inZone(args)),
      apply: (target, _this, args) => target(...inZone(args)),
    });
  }, MOVED_ZONE);
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const question = page.getByRole('dialog', { name: words.travelTitle });

  await test.step('the first run settles in Dubai without a question', async () => {
    await openSettings(page, words, 'language');
    // The settings row is on the device, so the question has had all it needs to decide, and asked nothing.
    await expect(page.getByTestId('time-zone-value')).toContainText('Cairo');
    await expect(question).toBeHidden();
    expect(await regionOnServer(email)).toMatch(/^Africa\/Cairo\|latn\|/);
  });

  await test.step('the choices of the section reach the server', async () => {
    await page.getByRole('radio', { name: words.numeralsArab, exact: true }).click();
    await page.getByRole('radio', { name: words.weekSunday, exact: true }).click();
    await page.getByRole('radio', { name: words.rolloverMidnight, exact: true }).click();
    await expect(
      page.getByRole('radio', { name: words.rolloverMidnight, exact: true }),
    ).toBeChecked();
    // Uploaded only once stored on the device, after the zone the first run settled in, which a reload now keeps.
    await expect.poll(() => regionOnServer(email)).toBe('Africa/Cairo|arab|0|midnight');
  });

  await test.step('a move of the device asks once, and keeping Cairo is remembered', async () => {
    await moveDevice(page, 'Europe/London');
    await expect(question).toBeVisible();
    // Closed once the answer is stored on the device, so the reload below cannot lose it.
    await question.getByRole('button', { name: words.travelKeep, exact: true }).click();
    await expect(question).toBeHidden();
    // As in sync.spec.ts: the page goes away once nothing waits, not in the middle of its sync.
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(page.getByTestId('time-zone-value')).toContainText('Cairo');
    await expect(question).toBeHidden();
    expect(await regionOnServer(email)).toBe('Africa/Cairo|arab|0|midnight');
    // Back in Dubai, which is a move too: asked again, and kept again for the rest of the walk.
    await moveDevice(page, 'Asia/Dubai');
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: words.travelKeep, exact: true }).click();
    await expect(question).toBeHidden();
  });

  await test.step('the zone of the device is offered, and taken only when asked', async () => {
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
