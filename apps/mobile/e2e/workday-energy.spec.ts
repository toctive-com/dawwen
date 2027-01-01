// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Workday & energy (E0 F0.9, T0.9-04; D-097) in the browser, in both directions: a fresh owner's week is every
// day 09:00–21:00 with the usual energy profile; a business gets its own Sun–Thu 10:00–18:00 week while the user keeps
// the default; and the energy profile, from a preset and painted by hour, reaches the server and survives a reload. The
// words are written out here, not taken from packages/i18n, so a wrong catalog entry fails.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { addWorkspaces, energyOnServer, restartPowerSync, workspaceWeeksOnServer } from './stack';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const WORDS = {
  ar: {
    section: 'يوم العمل والطاقة',
    energy: 'الطاقة على مدار اليوم',
    usualHours: '9:00 ص – 9:00 م',
    ownHours: '10:00 ص – 6:00 م',
    dayOff: 'إجازة',
    usual: 'عادي',
    night: 'بالليل',
    custom: 'مخصص',
    low: 'قليلة',
    hour10: /^10:00 ص\s*عالية$/,
    hour22Low: /^10:00 م\s*قليلة$/,
    own: 'مواعيد خاصة',
    energySaved: 'اتحفظ مستوى الطاقة',
    workSaved: 'اتحفظت أيام وساعات الشغل',
  },
  en: {
    section: 'Workday & energy',
    energy: 'Energy through the day',
    usualHours: '9:00 AM – 9:00 PM',
    ownHours: '10:00 AM – 6:00 PM',
    dayOff: 'Day off',
    usual: 'Usual',
    night: 'Night owl',
    custom: 'Custom',
    low: 'Low',
    hour10: /^10:00 AM\s*High$/,
    hour22Low: /^10:00 PM\s*Low$/,
    own: 'Its own hours',
    energySaved: 'Energy profile saved',
    workSaved: 'Work week saved',
  },
} as const;

/** The «بالليل» preset of F5.5, written out: off to 09, low 09–12, medium 12–20, high 20 to midnight. */
const NIGHT = [
  ...Array<string>(9).fill('off'),
  ...Array<string>(3).fill('low'),
  ...Array<string>(8).fill('medium'),
  ...Array<string>(4).fill('high'),
];

/** A value the server wrote as JSON, or null while it has none yet (`-`, empty): a poll retries instead of throwing. */
function jsonOrNull(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? '') as unknown;
  } catch {
    return null;
  }
}

// A fresh sync service for this spec: without it WebKit may never get the user_settings row after a reload.
test.beforeAll(restartPowerSync);

test('[F0.9-AC11] a fresh owner works every day 09:00–21:00, and a business keeps its own Sun–Thu 10:00–18:00', async ({
  page,
  words,
  language,
}) => {
  const own = WORDS[language];
  const email = await newOwner(language);
  await addWorkspaces(email, [
    {
      name: 'Example Kitchen',
      nameNorm: 'example kitchen',
      kind: 'business',
      color: 'orange',
      icon: 'utensils',
      sortKey: 'a1',
    },
  ]);
  await signInByCode(page, words, email);
  await page.goto('/settings/workday');
  await expect(page.getByRole('heading', { name: own.section, exact: true })).toBeVisible();
  const section = page.getByTestId('settings-section-workday');
  const mine = section.getByTestId('workday-mine');

  await test.step('every day a workday at 09:00–21:00, and the usual energy', async () => {
    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      await expect(mine.getByTestId(`work-week-day-${String(day)}`)).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await expect(mine.getByTestId(`work-week-hours-${String(day)}-value`)).toHaveText(
        own.usualHours,
      );
    }
    const energy = section.getByTestId('workday-energy');
    await expect(energy.getByRole('heading', { name: own.energy, exact: true })).toBeVisible();
    await expect(energy.getByRole('checkbox', { name: own.usual, exact: true })).toBeChecked();
    await expect(energy.getByTestId('energy-hour-10')).toHaveAccessibleName(own.hour10);
    expect(await energyOnServer(email)).toBe('-');
  });

  await test.step('the business gets its own week; the user keeps the default', async () => {
    const business = section
      .getByTestId('workday-workspaces')
      .locator('[data-testid^="workday-workspace-"][data-testid$="-choice"]');
    await business.getByRole('radio', { name: own.own, exact: true }).click();
    const week = section.locator('[data-testid^="workday-workspace-"][data-testid$="-week"]');
    // Friday and Saturday off: Sunday to Thursday.
    await week.locator('[data-testid$="-day-5"]').click();
    await week.locator('[data-testid$="-day-6"]').click();
    await week.locator('[data-testid$="-change-0"]').click();
    await week.locator('[data-testid$="-start-0"]').getByRole('spinbutton').first().focus();
    await page.keyboard.press('ArrowUp');
    await week.locator('[data-testid$="-end-0"]').getByRole('spinbutton').first().focus();
    for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowDown');
    await week.locator('[data-testid$="-apply-all"]').click();
    await expect(week.locator('[data-testid$="-hours-4-value"]')).toHaveText(own.ownHours);
    await expect(week.locator('[data-testid$="-hours-5-value"]')).toHaveText(own.dayOff);
    await week.locator('[data-testid$="-save"]').click();
    await expect(page.getByText(own.workSaved, { exact: true })).toBeVisible();

    await expect
      .poll(async () => {
        const [line] = await workspaceWeeksOnServer(email);
        const [, days, hours] = (line ?? '').split('|');
        return { days, hours: jsonOrNull(hours) };
      })
      .toEqual({
        days: '{0,1,2,3,4}',
        hours: [{ days: [0, 1, 2, 3, 4], start: '10:00', end: '18:00' }],
      });
    // The user's own week did not move.
    await expect(mine.getByTestId('work-week-hours-5-value')).toHaveText(own.usualHours);
  });
});

test('[T0.9-04] the energy profile from a preset and by hour reaches the server and survives a reload', async ({
  page,
  words,
  language,
}) => {
  const own = WORDS[language];
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page.goto('/settings/workday');
  const energy = page.getByTestId('workday-energy');
  await expect(energy.getByTestId('energy-hour-0')).toBeVisible();

  await test.step('the «بالليل» preset', async () => {
    await energy.getByRole('checkbox', { name: own.night, exact: true }).click();
    await energy.getByTestId('energy-save').click();
    await expect(page.getByText(own.energySaved, { exact: true })).toBeVisible();
    await expect(energy.getByTestId('energy-save')).toHaveCount(0);
    await expect.poll(async () => jsonOrNull(await energyOnServer(email))).toEqual(NIGHT);
  });

  await test.step('one hour painted low makes it custom', async () => {
    await energy.getByRole('radio', { name: own.low, exact: true }).click();
    await energy.getByTestId('energy-hour-22').click();
    await expect(energy.getByTestId('energy-hour-22')).toHaveAccessibleName(own.hour22Low);
    await expect(energy.getByText(own.custom, { exact: true })).toBeVisible();
    await energy.getByTestId('energy-save').click();
    const expected = [...NIGHT];
    expected[22] = 'low';
    await expect.poll(async () => jsonOrNull(await energyOnServer(email))).toEqual(expected);
  });

  await test.step('no accessibility error', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="settings-section-workday"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });

  await test.step('after a reload the profile is still the custom one', async () => {
    // As in sync.spec.ts: the page goes away once nothing waits, not in the middle of its sync.
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(energy.getByTestId('energy-hour-22')).toHaveAccessibleName(own.hour22Low);
    await expect(energy.getByText(own.custom, { exact: true })).toBeVisible();
    await expect(energy.getByRole('checkbox', { name: own.night, exact: true })).not.toBeChecked();
  });
});
