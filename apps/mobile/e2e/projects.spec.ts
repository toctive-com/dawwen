// SPDX-License-Identifier: AGPL-3.0-only
// A workspace's projects and a project's page (E4 F4.2, T4.2-07) in the browser, in both directions: the projects arrive
// through PowerSync in their groups, a group folds, a project opens beside the list on a wide window and alone on a
// phone, a status change shows at once, and a move to another workspace shows its count first (F4.2-AC3). The screens'
// own cases are in test/projects.test.tsx.
import { expect, test } from './fixtures';
import { addProjects, addWorkspaces, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

const OPENING = 'افتتاح فرع التجمع';
const MENU = 'تجديد المنيو';

test('[F4.2-AC3] projects: groups, the project page beside the list, status and a move with its count', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addWorkspaces(email, [
    {
      name: 'Example Studio',
      nameNorm: 'example studio',
      kind: 'business',
      color: 'blue',
      icon: 'palette',
      sortKey: 'a2',
    },
  ]);
  await addProjects(email);

  const list = page.getByTestId('project-list');
  const rows = list.getByRole('listitem');

  await test.step("a workspace's page lists its projects in their groups, right to left in Arabic", async () => {
    await page
      .getByRole('navigation', { name: words.navigation })
      .getByRole('link', { name: words.workspacesTab })
      .click();
    // Personal is first; the row's own button opens the page (its menu has the editing).
    await page
      .getByTestId('workspaces-live')
      .getByRole('listitem')
      .first()
      .getByRole('button')
      .first()
      .click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    await expect(list.getByRole('heading', { name: words.projects })).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(OPENING);
    await expect(rows.last()).toContainText(MENU);
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  });

  await test.step('a group folds away and opens again', async () => {
    const group = list.getByRole('button', { name: 'الفروع' });
    await expect(group).toHaveAttribute('aria-expanded', 'true');
    await group.click();
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await expect(rows).toHaveCount(1);
    await group.click();
    await expect(rows).toHaveCount(2);
  });

  const projectPage = page.getByTestId('project-page');
  await test.step('a project opens beside the list, with its progress, "ليه؟" line and items', async () => {
    await rows.first().getByRole('button').click();
    await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: OPENING, exact: true })).toBeVisible();
    await expect(list).toBeVisible();
    await expect(page.getByTestId('project-progress')).toHaveText(words.progressOneOfTwo);
    await expect(page.getByTestId('project-why')).toContainText(words.why);
    await expect(page.getByTestId('project-why')).toContainText(words.noGoal);
    await expect(projectPage.getByRole('heading', { name: words.openItems })).toBeVisible();
    await expect(page.getByTestId('project-items-open')).toContainText('تعيين طاقم الفرع');
    await expect(page.getByTestId('project-items-open')).toContainText('مقابلة الشيف');
  });

  await test.step('pausing shows at once, also in the list', async () => {
    await page.getByRole('button', { name: words.projectActions }).click();
    await page.getByRole('menuitem', { name: words.pauseProject }).click();
    await expect(page.getByTestId('project-header')).toContainText(words.paused);
    await expect(rows.first()).toContainText(words.paused);
  });

  await test.step('[F4.2-AC3] a move shows how many items go first, then the list follows the project', async () => {
    await page.getByRole('button', { name: words.projectActions }).click();
    await page.getByRole('menuitem', { name: words.moveProject }).click();
    await page.getByTestId('move-targets').getByRole('button', { name: 'Example Studio' }).click();
    await expect(page.getByText(words.moveThree)).toBeVisible();
    await page.getByRole('button', { name: words.move, exact: true }).click();
    await expect(page.getByTestId('project-header')).toContainText('Example Studio');
    await expect(page.getByRole('heading', { name: 'Example Studio', exact: true })).toBeVisible();
    await expect(rows).toHaveCount(1);
  });

  await test.step('on a phone the project shows alone, and Back returns to its list', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(list).toBeHidden();
    await page.getByTestId('screen-project').getByRole('button', { name: words.back }).click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(OPENING);
  });
});
