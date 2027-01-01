// SPDX-License-Identifier: AGPL-3.0-only
// The shell of Settings (F0.9, T0.9-01) in the browser: the two panes of a wide window and the stacked layout of a narrow
// one, settings search with the keyboard, the links `/settings/<section>` from a cold start, and no accessibility error,
// in both directions. The rules of search and the table of sections are unit tests (packages/core, apps/mobile/test).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** The sections of the IA, in order (packages/core/src/settings/sections.ts). */
const SECTIONS = 14;

// One sign-in for the whole walk: the API limits sign-ins per address, and the other specs need theirs.
test('[T0.9-01] Settings: panes, search, links and the keyboard', async ({
  page,
  words,
  language,
}) => {
  await signInByCode(page, words, await newOwner(language));
  const list = page.getByRole('list', { name: words.settingsSections, exact: true });
  const sidebar = page.getByRole('navigation', { name: words.navigation, exact: true });
  const row = (id: string) => page.getByTestId(`settings-row-${id}`).getByRole('button');

  await test.step('a wide window has the list at the start and a pane for the chosen section', async () => {
    await sidebar.getByRole('link', { name: words.settings, exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
    await expect(list.getByRole('button')).toHaveCount(SECTIONS);
    await expect(page.getByText(words.settingsNothingChosen)).toBeVisible();
    // The list is at the start: on the right in Arabic.
    const listBox = await list.boundingBox();
    const paneBox = await page.getByText(words.settingsNothingChosen).boundingBox();
    expect((listBox?.x ?? 0) > (paneBox?.x ?? 0)).toBe(words.dir === 'rtl');

    await row('time').click();
    await expect(page).toHaveURL(/\/settings\/time$/);
    await expect(page.getByRole('heading', { name: words.timeSection, exact: true })).toBeVisible();
    await expect(row('time')).toHaveAttribute('aria-current', 'page');
    // Time & prayer holds the city picker (T5.6-02): Cairo is the city until the user chooses.
    const picker = page.getByTestId('city-picker');
    await expect(picker.getByRole('heading', { name: words.city, exact: true })).toBeVisible();
    await expect(picker.getByRole('button', { name: words.useMyLocation })).toBeVisible();
    await expect(picker.getByTestId('city-eg-cairo')).toContainText(words.cairo);
    await expect(sidebar.getByRole('link', { name: words.settings, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="screen-settings-section"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });

  await test.step('settings search finds a section, and Enter opens it', async () => {
    const search = page.getByLabel(words.settingsSearch);
    await search.fill(words.settingsPrayer);
    // Time & prayer and Prayer & seasons; Enter opens the first.
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(page.getByTestId('settings-search-result')).toHaveText(words.settingsTwoResults);
    await search.fill('');
    await expect(list.getByRole('button')).toHaveCount(SECTIONS);

    await page.goto('/settings');
    await search.focus();
    await page.keyboard.type(words.settingsPrayer);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/settings\/time$/);
  });

  await test.step('Tab goes from search to the sections, and Enter opens one', async () => {
    await page.goto('/settings');
    await page.getByLabel(words.settingsSearch).focus();
    await page.keyboard.press('Tab');
    await expect(row('account')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/settings\/account$/);
    await expect(
      page.getByRole('heading', { name: words.accountSection, exact: true }),
    ).toBeVisible();
  });

  await test.step('a link to a section opens it from a cold start; an unknown one opens Today', async () => {
    await page.goto('/settings/usage');
    await expect(
      page.getByRole('heading', { name: words.usageSection, exact: true }),
    ).toBeVisible();
    await expect(row('usage')).toHaveAttribute('aria-current', 'page');
    await page.goto('/settings/usage?token=x');
    await expect(page).toHaveURL(/\/settings\/usage$/);
    await page.goto('/settings/letters');
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByText(words.notYet)).toBeVisible();
  });

  await test.step('a narrow window shows the list, then the section alone, and Back returns', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/settings');
    await expect(list.getByRole('button')).toHaveCount(SECTIONS);
    // With the keyboard: the list that had the focus is hidden, so the title of the section takes it.
    await row('about').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/settings\/about$/);
    await expect(
      page.getByTestId('screen-settings-section').getByTestId('screen-title'),
    ).toBeFocused();
    // The أنا screen stays mounted behind Settings, hidden, so nothing in it takes the focus or is read out.
    await expect(page.getByTestId('screen-me')).toBeHidden();
    // The bar names the section; the list is hidden behind it.
    await expect(
      page.getByRole('heading', { name: words.aboutSection, exact: true }),
    ).toBeVisible();
    await expect(list).toBeHidden();
    await page.getByRole('button', { name: words.back, exact: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(list).toBeVisible();
    await page.getByRole('button', { name: words.back, exact: true }).click();
    await expect(page).toHaveURL(/\/me$/);

    await page.goto('/settings');
    // The page loads first: axe looks at what is there when it starts.
    await expect(list.getByRole('button')).toHaveCount(SECTIONS);
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="screen-settings"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
