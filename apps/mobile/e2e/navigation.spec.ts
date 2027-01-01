// SPDX-License-Identifier: AGPL-3.0-only
// The frame of the web app (E4 F4.7, T4.7-01): the routes of the registry from a cold start, the sidebar of a wide window,
// the tab bar of a narrow one, and a link to a place this build does not have, in both directions. The registry's own
// table-driven tests are in packages/core and apps/mobile/test/shell.test.tsx.
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { newOwner, signInByCode } from './steps';

const PERSON = '01900000-0000-7000-9000-000000000021';

/** The M1 rows of packages/core/src/shell/route-map.ts, with the title each screen shows. */
const ROUTES: [string, (words: Words) => string][] = [
  ['/today', (words) => words.today],
  ['/inbox', (words) => words.inbox],
  ['/inbox?segment=unfiled', (words) => words.inbox],
  ['/search', (words) => words.search],
  ['/w', (words) => words.workspacesTab],
  ['/w/tags', (words) => words.tags],
  ['/people', (words) => words.people],
  ['/people?filter=waiting', (words) => words.people],
  ['/people/new', (words) => words.addPerson],
  [`/people/${PERSON}`, (words) => words.person],
  [`/people/${PERSON}/edit`, (words) => words.editPerson],
  [`/people/${PERSON}/names`, (words) => words.personNames],
  ['/me', (words) => words.me],
  ['/settings', (words) => words.settings],
];

// One sign-in for the whole walk: the API limits sign-ins per address, and the other specs need theirs.
test('[F4.7-AC2] [F4.7-AC7] [F4.7-AC11] the frame: routes, sidebar, tabs and unknown links', async ({
  page,
  words,
  language,
}) => {
  await signInByCode(page, words, await newOwner(language));
  await expect(page).toHaveURL(/\/today$/);

  await test.step('every registered route opens from a cold start', async () => {
    for (const [path, title] of ROUTES) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`${path.replace('?', '\\?')}$`));
      // The first heading is the title of the screen; Workspaces has its list's heading below it.
      await expect(
        page.getByRole('heading', { name: title(words), exact: true }).first(),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
    }
  });

  await test.step('the web has no app lock (F0.4): Settings says so, and nothing locks', async () => {
    await page.goto('/settings/account');
    await expect(page.getByRole('heading', { name: words.appLock, exact: true })).toBeVisible();
    await expect(page.getByTestId('app-lock-unavailable')).toHaveText(words.noAppLock);
    await expect(page.getByTestId('app-lock')).toHaveCount(0);
  });

  await test.step('a wide window has the sidebar in route-map order, with Settings at the bottom', async () => {
    await page.goto('/today');
    const sidebar = page.getByRole('navigation', { name: words.navigation });
    await expect(sidebar.getByRole('link')).toHaveText([
      words.search,
      words.today,
      words.inbox,
      words.workspacesTab,
      words.people,
      words.settings,
    ]);
    await expect(page.getByRole('tablist', { name: words.navigation })).toHaveCount(0);
    await expect(sidebar.getByRole('link', { name: words.today })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await sidebar.getByRole('link', { name: words.people }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(sidebar.getByRole('link', { name: words.people })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await sidebar.getByRole('link', { name: words.inbox }).click();
    await expect(page).toHaveURL(/\/inbox$/);

    // Search lives in the sidebar here, so it keeps the sidebar, with its own row lit.
    await sidebar.getByRole('link', { name: words.search }).click();
    await expect(page).toHaveURL(/\/search$/);
    const besideSearch = page.getByRole('navigation', { name: words.navigation });
    await expect(besideSearch.getByRole('link', { name: words.search })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await besideSearch.getByRole('link', { name: words.today }).click();
    await expect(page).toHaveURL(/\/today$/);
  });

  await test.step('an address with values the registry does not declare keeps only the declared ones', async () => {
    await page.goto('/people?filter=waiting&sort=name&token=x');
    await expect(page).toHaveURL(/\/people\?filter=waiting$/);
    await page.goto('/inbox?segment=spam');
    await expect(page).toHaveURL(/\/inbox$/);
  });

  await test.step('a link to a place this build does not have opens Today and says so', async () => {
    await page.goto('/letters');
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByText(words.notYet)).toBeVisible();
    // Read, so closed: in the narrow window of the next step it would lie on the tab bar until it times out.
    await page.getByRole('button', { name: words.close, exact: true }).click();
    await expect(page.getByText(words.notYet)).toHaveCount(0);
  });

  await test.step('a narrow window has four tabs in reading order, and أنا opens People', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const bar = page.getByRole('tablist', { name: words.navigation });
    await expect(bar.getByRole('tab')).toHaveText([
      words.today,
      words.inbox,
      words.workspacesTab,
      words.me,
    ]);
    // Reading order: in Arabic the first tab is on the right.
    const first = await bar.getByRole('tab').first().boundingBox();
    const last = await bar.getByRole('tab').last().boundingBox();
    expect((first?.x ?? 0) > (last?.x ?? 0)).toBe(words.dir === 'rtl');

    await bar.getByRole('tab', { name: words.me }).click();
    await expect(page).toHaveURL(/\/me$/);
    await page.getByRole('button', { name: words.people }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(bar.getByRole('tab', { name: words.me })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: words.back }).click();
    await expect(page).toHaveURL(/\/me$/);

    await page.getByRole('button', { name: words.search }).click();
    await expect(page).toHaveURL(/\/search$/);
  });
});
