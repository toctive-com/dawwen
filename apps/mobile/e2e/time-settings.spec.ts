// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Time & prayer (E0 F0.9, T0.9-03) in the browser, in both directions: the city, the prayer method, the days
// off, the holidays, the time of the morning brief, the weekly review slot and the link to quiet hours, with no
// accessibility error. Then the other F2.4 fields of `time_prefs` (T2.4-10): the reading of a bare hour and the two
// conventions in Language & region, and the shared work-week control in Workday & energy, for the user and for a
// business of its own. The words are written out here, not taken from packages/i18n, so a wrong catalog entry fails.
// Today's prayer table and the D-042 payload test are unit tests (apps/mobile/test/time-section.test.tsx): `admin:bootstrap`
// leaves the religious features unanswered, so the table is hidden here and the page says why.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const WORDS = {
  ar: {
    prayerHeading: 'مواقيت الصلاة',
    method: 'الهيئة المصرية العامة للمساحة',
    asr: 'الجمهور (الشافعي)',
    prayerHidden: 'مواقيت الصلاة مش ظاهرة: المزايا الدينية مقفولة.',
    alexandria: 'الإسكندرية',
    selected: 'مختارة',
    daysOff: 'أيام الإجازة',
    noDaysOff: 'مفيش أيام إجازة',
    friday: 'الجمعة',
    holidays: 'الإجازات المصرية',
    ramadan: 'رمضان',
    saved: 'اتحفظ',
    reviewFallback: 'الجمعة الساعة 2:00 م',
    openNotifications: 'فتح الإشعارات',
    notificationsSection: 'الإشعارات',
    bareAsk: 'اسأل دايمًا',
    askHint: '«الساعة 5» تبقى 5 العصر. من 7 لـ 11 دوّن بيسأل دايمًا: الصبح ولا بالليل؟',
    weekEnd: 'آخر يوم عمل في الأسبوع: الجمعة',
    weekEndThursday: 'آخر يوم عمل في الأسبوع: الخميس',
    monthEnd: 'آخر يوم في الشهر',
    workWeek: 'أسبوع العمل',
    usualHours: '9:00 ص – 9:00 م',
    dayOff: 'إجازة',
    workSaved: 'اتحفظت أيام وساعات الشغل',
    workspaceHours: 'مواعيد مساحات العمل',
    noBusiness: 'مفيش مساحات عمل لسه.',
  },
  en: {
    prayerHeading: 'Prayer times',
    method: 'Egyptian General Authority of Survey',
    asr: "Standard (Shafi'i)",
    prayerHidden: 'Prayer times are hidden: the religious features are off.',
    alexandria: 'Alexandria',
    selected: 'Selected',
    daysOff: 'Days off',
    noDaysOff: 'No days off',
    friday: 'Friday',
    holidays: 'Egyptian holidays',
    ramadan: 'Ramadan',
    saved: 'Saved',
    reviewFallback: 'Friday at 2:00 PM',
    openNotifications: 'Open Notifications',
    notificationsSection: 'Notifications',
    bareAsk: 'Always ask',
    askHint: '“At 5” is 5 PM. From 7 to 11, Dawwen always asks: morning or evening?',
    weekEnd: 'The last workday of the week: Friday',
    weekEndThursday: 'The last workday of the week: Thursday',
    monthEnd: 'The last day of the month',
    workWeek: 'Work week',
    usualHours: '9:00 AM – 9:00 PM',
    dayOff: 'Day off',
    workSaved: 'Work week saved',
    workspaceHours: 'Workspace hours',
    noBusiness: 'No businesses yet.',
  },
} as const;

// A fresh sync service for this spec: without it WebKit may never get the user_settings row (as in #228, #231).
test.beforeAll(restartPowerSync);

test('[T0.9-03] Settings → Time & prayer', async ({ page, words, language }) => {
  const own = WORDS[language];
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/time');
  await expect(page.getByRole('heading', { name: words.timeSection, exact: true })).toBeVisible();
  const section = page.getByTestId('settings-section-time');
  // The choices wait for the synced user_settings row; then the city picker replaces the note.
  await expect(section.getByTestId('city-picker')).toBeVisible();
  await expect(section.getByTestId('time-waiting')).toHaveCount(0);

  await test.step('the city and the prayer method', async () => {
    const prayer = section.getByTestId('time-prayer');
    await expect(
      prayer.getByRole('heading', { name: own.prayerHeading, exact: true }),
    ).toBeVisible();
    await expect(prayer.getByText(own.method, { exact: true })).toBeVisible();
    await expect(prayer.getByText(own.asr, { exact: true })).toBeVisible();
    await expect(prayer.getByText(own.prayerHidden, { exact: true })).toBeVisible();

    await section.getByTestId('city-search').fill(own.alexandria);
    await section.getByTestId('city-eg-alexandria').click();
    // The synced row comes back with the city: it is the chosen one.
    await expect(section.getByTestId('city-eg-alexandria')).toContainText(own.alexandria);
    await expect(section.getByTestId('city-eg-alexandria')).toContainText(own.selected);
  });

  await test.step('a day off', async () => {
    const days = section.getByTestId('time-days-off');
    await expect(days.getByRole('heading', { name: own.daysOff, exact: true })).toBeVisible();
    await expect(days.getByText(own.noDaysOff, { exact: true })).toBeVisible();
    const friday = days.getByTestId('day-off-5');
    await expect(friday).toContainText(own.friday);
    await friday.click();
    await expect(days.getByText(own.noDaysOff, { exact: true })).toHaveCount(0);
    // And back: every day a workday again (D-097).
    await friday.click();
    await expect(days.getByText(own.noDaysOff, { exact: true })).toBeVisible();
  });

  await test.step('the holidays and the weekly review slot', async () => {
    const holidays = section.getByTestId('time-holidays');
    await expect(holidays.getByRole('heading', { name: own.holidays, exact: true })).toBeVisible();
    await expect(holidays.getByTestId('holiday-ramadan')).toContainText(own.ramadan);
    await expect(section.getByTestId('time-review-slot')).toHaveText(own.reviewFallback);
  });

  await test.step('the time of the morning brief', async () => {
    const brief = section.getByTestId('brief-time');
    const hour = brief.getByRole('spinbutton').first();
    await hour.focus();
    await page.keyboard.press('ArrowUp');
    await section.getByTestId('brief-time-save').click();
    await expect(page.getByText(own.saved, { exact: true })).toBeVisible();
    await expect(section.getByTestId('brief-time-save')).toHaveCount(0);
    await expect(hour).toHaveAttribute('aria-valuenow', '9');
  });

  await test.step('no accessibility error', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="settings-section-time"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });

  await test.step('quiet hours are in Notifications', async () => {
    await section.getByRole('button', { name: own.openNotifications, exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/notifications$/);
    await expect(
      page.getByRole('heading', { name: own.notificationsSection, exact: true }),
    ).toBeVisible();
  });
});

test('[T2.4-10] the F2.4 fields of time_prefs: a bare hour, the conventions and the work week', async ({
  page,
  words,
  language,
}) => {
  const own = WORDS[language];
  await signInByCode(page, words, await newOwner(language));
  // One page load, then the list of sections: each load recompiles SQLite in WebKit (see language-region.spec.ts).
  const row = (id: string) => page.getByTestId(`settings-row-${id}`).getByRole('button');
  await page.goto('/settings/language');

  await test.step('a bare hour and the conventions in Language & region', async () => {
    const section = page.getByTestId('settings-section-language');
    await expect(section.getByTestId('week-end')).toContainText(own.weekEnd);
    await expect(section.getByTestId('month-end')).toContainText(own.monthEnd);
    const ask = section.getByRole('radio', { name: own.bareAsk, exact: true });
    await ask.click();
    // The synced row comes back with the choice, and the hint follows it.
    await expect(ask).toBeChecked();
    await expect(section.getByText(own.askHint, { exact: true })).toBeVisible();
  });

  await test.step('the work week in Workday & energy', async () => {
    await row('workday').click();
    await expect(page).toHaveURL(/\/settings\/workday$/);
    const section = page.getByTestId('settings-section-workday');
    const mine = section.getByTestId('workday-mine');
    await expect(mine.getByRole('heading', { name: own.workWeek, exact: true })).toBeVisible();
    await expect(mine.getByTestId('work-week-hours-5-value')).toHaveText(own.usualHours);
    // Friday off: a draft until it is saved in one write.
    await mine.getByTestId('work-week-day-5').click();
    await expect(mine.getByTestId('work-week-hours-5-value')).toHaveText(own.dayOff);
    await mine.getByTestId('work-week-save').click();
    await expect(page.getByText(own.workSaved, { exact: true })).toBeVisible();
    await expect(mine.getByTestId('work-week-save')).toHaveCount(0);
    await expect(mine.getByTestId('work-week-hours-5-value')).toHaveText(own.dayOff);
    // A fresh owner has only the Personal workspace, which is the user's own week.
    const workspaces = section.getByTestId('workday-workspaces');
    await expect(
      workspaces.getByRole('heading', { name: own.workspaceHours, exact: true }),
    ).toBeVisible();
    await expect(workspaces.getByTestId('workday-workspaces-none')).toHaveText(own.noBusiness);
  });

  await test.step('no accessibility error', async () => {
    await expect(page.getByTestId('work-week')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="settings-section-workday"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });

  await test.step('«آخر الأسبوع» follows the work week', async () => {
    await row('language').click();
    await expect(page.getByTestId('week-end')).toContainText(own.weekEndThursday);
  });
});
