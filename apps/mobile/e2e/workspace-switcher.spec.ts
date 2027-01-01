// SPDX-License-Identifier: AGPL-3.0-only
// The switcher of the header on web (F4.1 Behavior 5, T4.1-06): a popover with "All businesses" pinned first, the
// workspaces in their order without the archived one, search from eight workspaces on, and Ctrl/Cmd+0…9. The scope stays
// on this device after a reload. The sheet of phones runs in test/workspace-switcher.test.tsx.
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Language, Words } from './languages';
import { addWorkspaces, type NewWorkspace, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const business = (name: string, nameNorm: string, sortKey: string): NewWorkspace => ({
  name,
  nameNorm,
  kind: 'business',
  color: 'teal',
  icon: 'briefcase',
  sortKey,
});

/** After the Personal workspace (`a0`): seven live ones, so eight in all and the search field shows, and an archived one. */
const WORKSPACES: NewWorkspace[] = [
  business('ورشة تجريبية', 'ورشه تجريبيه', 'a1'),
  business('Example Studio', 'example studio', 'a2'),
  business('مطبخ تجريبي', 'مطبخ تجريبي', 'a3'),
  business('Sample Shop', 'sample shop', 'a4'),
  business('مكتب تجريبي', 'مكتب تجريبي', 'a5'),
  business('Demo Agency', 'demo agency', 'a6'),
  business('مخزن تجريبي', 'مخزن تجريبي', 'a7'),
  { ...business('Closed Branch', 'closed branch', 'a8'), isArchived: true },
];
const IN_ORDER = ['شخصي', ...WORKSPACES.filter((w) => !w.isArchived).map((w) => w.name)];

const header = (page: Page) => page.getByTestId('shell-header');
const chip = (page: Page, name: string) => header(page).getByRole('button', { name, exact: true });
const switcher = (page: Page) => page.getByTestId('switcher');
const choiceNames = (panel: Locator) =>
  panel
    .getByRole('radio')
    .evaluateAll((radios) => radios.map((radio) => radio.getAttribute('aria-label')));

async function openSwitcher(page: Page, scopeName: string): Promise<Locator> {
  await chip(page, scopeName).click();
  const panel = switcher(page);
  await expect(panel).toBeVisible();
  return panel;
}

async function signIn(page: Page, words: Words, language: Language): Promise<void> {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addWorkspaces(email, WORKSPACES);
}

test(`[F4.1-AC5] [F4.1-AC7] the header opens a popover: All businesses first, the live workspaces in order, search from eight`, async ({
  page,
  words,
  language,
}) => {
  await signIn(page, words, language);
  const panel = await openSwitcher(page, words.portfolio);
  await expect(
    page.getByRole('radiogroup', { name: words.switchBusiness, exact: true }),
  ).toBeVisible();
  // The rows arrive through sync while the popover is open.
  await expect.poll(() => choiceNames(panel)).toEqual([words.portfolio, ...IN_ORDER]);
  await expect(panel.getByRole('radio', { name: words.portfolio, exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // Web shows the shortcut of each of the first nine places.
  // A Mac says ⌘, the others Ctrl.
  await expect(panel.getByText(/^(Ctrl\+|⌘)0$/)).toBeVisible();
  await expect(panel.getByText(/^(Ctrl\+|⌘)8$/)).toBeVisible();

  // Eight workspaces: the field is there, and the Arabic fold finds «ورشة» from «ورشه».
  const search = panel.getByLabel(words.searchBusinesses, { exact: true });
  await search.fill('ورشه');
  await expect.poll(() => choiceNames(panel)).toEqual([words.portfolio, 'ورشة تجريبية']);
  await search.fill('studio');
  await expect.poll(() => choiceNames(panel)).toEqual([words.portfolio, 'Example Studio']);

  await panel.getByRole('radio', { name: 'Example Studio', exact: true }).click();
  await expect(switcher(page)).toHaveCount(0);
  await expect(chip(page, 'Example Studio')).toBeVisible();
  await expect(chip(page, 'Example Studio')).toHaveAttribute('aria-expanded', 'false');
  // The chip of a workspace replaced that of the portfolio, and it has the focus back.
  await expect(chip(page, 'Example Studio')).toBeFocused();

  // The scope belongs to this device and outlives a reload.
  await page.reload();
  await expect(chip(page, 'Example Studio')).toBeVisible();

  const again = await openSwitcher(page, 'Example Studio');
  await expect(again.getByRole('radio', { name: 'Example Studio', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await again.getByRole('radio', { name: words.portfolio, exact: true }).click();
  await expect(chip(page, words.portfolio)).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
});

test(`[F4.1] Ctrl/Cmd+1…9 switch to the workspace at that place and Ctrl/Cmd+0 to All businesses`, async ({
  page,
  words,
  language,
}) => {
  await signIn(page, words, language);
  // Wait for the workspaces to arrive, then close the list again.
  const panel = await openSwitcher(page, words.portfolio);
  await expect.poll(() => choiceNames(panel)).toEqual([words.portfolio, ...IN_ORDER]);
  await page.keyboard.press('Escape');
  await expect(switcher(page)).toHaveCount(0);
  await expect(chip(page, words.portfolio)).toBeFocused();

  // The chip has the focus, and keeps it while the keys put another chip in its place.
  await page.keyboard.press('ControlOrMeta+2');
  await expect(chip(page, IN_ORDER[1]!)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+8');
  await expect(chip(page, IN_ORDER[7]!)).toBeFocused();
  // The ninth place is empty: nothing changes.
  await page.keyboard.press('ControlOrMeta+9');
  await expect(chip(page, IN_ORDER[7]!)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+0');
  await expect(chip(page, words.portfolio)).toBeFocused();

  // The keys work while a text field has the focus too: here the search field of the open list.
  const searching = await openSwitcher(page, words.portfolio);
  const search = searching.getByLabel(words.searchBusinesses, { exact: true });
  await search.focus();
  await search.press('ControlOrMeta+1');
  await expect(searching.getByRole('radio', { name: IN_ORDER[0]!, exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await search.press('ControlOrMeta+0');
  await expect(
    searching.getByRole('radio', { name: words.portfolio, exact: true }),
  ).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(switcher(page)).toHaveCount(0);

  // Manage businesses opens the workspaces tab.
  const list = await openSwitcher(page, words.portfolio);
  await list.getByRole('button', { name: words.manageBusinesses, exact: true }).click();
  await expect(page).toHaveURL(/\/w$/);
});
