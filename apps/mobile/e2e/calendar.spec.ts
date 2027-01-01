// SPDX-License-Identifier: AGPL-3.0-only
// The calendar view of a workspace (E4 F4.5 Behavior 4, T4.5-09) in the browser, in both directions: the week from the
// start side (Saturday on the right in Arabic), a drag of a task to Sunday that reaches the server and one undo that
// brings it back (F4.5-AC4), a key that moves an event along the screen and keeps the focus on it (F4.5-AC5), no axe
// error in the week and the month, the views and pages, and Back to the projects. The screens' own cases are in
// test/calendar.test.tsx and test/calendar-keys.web.test.tsx.
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addCalendarItems, itemDatesOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys. WebKit reads the synced rows again after a reload.
test.beforeAll(restartPowerSync);

const WEEK = 'calendar=week&day=2027-01-06';
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoAxeViolation(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include('[data-testid="calendar"]')
    .withTags(WCAG)
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
}

test('[F4.5-AC4] [F4.5-AC5] calendar: the week from the start side, drag with undo, keys, views and pages', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const { event, task } = await addCalendarItems(email);

  await test.step("the workspace's page opens its calendar", async () => {
    await page
      .getByRole('navigation', { name: words.navigation })
      .getByRole('link', { name: words.workspacesTab })
      .click();
    await page
      .getByTestId('workspaces-live')
      .getByRole('listitem')
      .first()
      .getByRole('button')
      .first()
      .click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: words.calendar }).click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}\?view=calendar$/);
    await expect(page.getByTestId('calendar')).toBeVisible();
    // The calendar is a new entry of the history: Back comes to the projects, and Forward to the calendar again.
    await page.goBack();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId('project-list')).toBeVisible();
    await page.goForward();
    await expect(page.getByTestId('calendar')).toBeVisible();
  });

  await test.step('a link keeps the view and the day; after the reload the rows come from the device', async () => {
    await page.goto(`${page.url()}&${WEEK}`);
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await expect(page.getByTestId(`entry-task:${task}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`entry-event:${event}`)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  });

  await test.step('[F4.5-AC5] the week has no accessibility error', async () => {
    await expectNoAxeViolation(page);
  });

  await test.step('Saturday is the first day, at the start side: on the right in Arabic', async () => {
    const saturday = await page.getByTestId('head-2027-01-02').boundingBox();
    const friday = await page.getByTestId('head-2027-01-08').boundingBox();
    expect(saturday && friday).toBeTruthy();
    if (!saturday || !friday) return;
    if (words.dir === 'rtl') expect(saturday.x).toBeGreaterThan(friday.x);
    else expect(saturday.x).toBeLessThan(friday.x);
  });

  await test.step('[F4.5-AC4] dragging the task to Sunday sets scheduled_for, and one undo brings Thursday back', async () => {
    const chip = page.getByTestId(`entry-press-task:${task}`);
    const from = await chip.boundingBox();
    const sunday = await page.getByTestId('head-2027-01-03').boundingBox();
    expect(from && sunday).toBeTruthy();
    if (!from || !sunday) return;
    const y = from.y + from.height / 2;
    await page.mouse.move(from.x + from.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(sunday.x + sunday.width / 2, y, { steps: 12 });
    await page.mouse.up();
    await expect(
      page.getByTestId('all-day-2027-01-03').getByTestId(`entry-task:${task}`),
    ).toBeVisible();
    await expect.poll(() => itemDatesOnServer(task)).toBe('2027-01-03 -');
    await page.getByRole('button', { name: words.undo }).click();
    await expect(
      page.getByTestId('all-day-2027-01-07').getByTestId(`entry-task:${task}`),
    ).toBeVisible();
    await expect.poll(() => itemDatesOnServer(task)).toBe('2027-01-07 -');
  });

  await test.step('[F4.5-AC5] the arrow towards the end of the week moves the event a day later, focus and all', async () => {
    await page.getByTestId(`entry-press-event:${event}`).focus();
    await page.keyboard.press(words.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
    await expect(
      page.getByTestId('day-2027-01-04').getByTestId(`entry-event:${event}`),
    ).toBeVisible();
    await expect(page.getByTestId(`entry-press-event:${event}`)).toBeFocused();
    await expect.poll(() => itemDatesOnServer(event)).toBe('- 2027-01-04T08:00Z');
  });

  await test.step('[F4.5-AC5] the menu of a block moves it too: "Move to" Sunday', async () => {
    await page.getByTestId(`entry-press-event:${event}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: words.sundayJan3 }).click();
    await expect(
      page.getByTestId('day-2027-01-03').getByTestId(`entry-event:${event}`),
    ).toBeVisible();
    await expect.poll(() => itemDatesOnServer(event)).toBe('- 2027-01-03T08:00Z');
  });

  await test.step('the views switch and the pages turn', async () => {
    await page.getByRole('radio', { name: words.calendarMonth, exact: true }).click();
    await expect(page.getByTestId('calendar-month')).toBeVisible();
    await expect(page).toHaveURL(/calendar=month/);
    await expect(page.getByTestId('cell-2027-01-31')).toBeVisible();
    await expectNoAxeViolation(page);
    await page.getByRole('radio', { name: words.calendarDay, exact: true }).click();
    await expect(page.getByTestId(/^day-\d{4}-\d{2}-\d{2}$/)).toHaveCount(1);
    await expect(page.getByTestId('day-2027-01-06')).toBeVisible();
    await page.getByRole('button', { name: words.calendarNext }).click();
    await expect(page.getByTestId('day-2027-01-07')).toBeVisible();
    await expect(page).toHaveURL(/day=2027-01-07/);
  });
});
