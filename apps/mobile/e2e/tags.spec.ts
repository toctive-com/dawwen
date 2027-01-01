// SPDX-License-Identifier: AGPL-3.0-only
// The tag manager and the group manager (E4 F4.2 Behaviors 2 and 5, T4.2-09) in the browser, in both directions: the tags
// arrive through PowerSync with their counts, a rename and its undo, a merge with its preview first and its undo
// (F4.2-AC5), each reaching the server; then a workspace's groups: create, put a project in one, move, delete (the
// project stays) and undo. The screens' own cases are in test/tags.test.tsx and test/project-groups.test.tsx.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Words } from './languages';
import { addProjects, addTags, restartPowerSync, tagsOnServer } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys; WebKit reads the synced rows after a reload too.
test.beforeAll(restartPowerSync);

const SUPPLIERS = 'موردين';
const THE_SUPPLIERS = 'الموردين';

async function openWorkspaces(page: Page, words: Words) {
  await page
    .getByRole('navigation', { name: words.navigation })
    .getByRole('link', { name: words.workspacesTab })
    .click();
  await expect(page).toHaveURL(/\/w$/);
}

/** The toast's undo; the toast says the change is undone. */
async function undo(page: Page, words: Words) {
  await page.getByTestId('toast').getByRole('button', { name: words.undo }).click();
}

test('[F4.2-AC5] tags: rename and merge with a preview, each undone, on the device and the server', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addTags(email);

  const all = page.getByTestId('tags-all');
  const row = (name: string) =>
    all.getByRole('listitem').filter({ has: page.getByText(`#${name}`, { exact: true }) });

  await test.step('the Workspaces tab opens the tags, with how many items carry each', async () => {
    await openWorkspaces(page, words);
    await page.getByTestId('workspaces-tags').getByRole('button', { name: words.tags }).click();
    await expect(page).toHaveURL(/\/w\/tags$/);
    await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
    // WebKit opens the database slowly: the rows come once PowerSync has them.
    await expect(row(SUPPLIERS)).toContainText(words.tagItems[2], { timeout: 30_000 });
    await expect(row(THE_SUPPLIERS)).toContainText(words.tagItems[1]);
  });

  await test.step('a rename shows at once, and the undo puts the old name back', async () => {
    await row(SUPPLIERS)
      .getByRole('button', { name: words.tagActions(SUPPLIERS) })
      .click();
    await page.getByRole('menuitem', { name: words.tagRename }).click();
    await page.getByLabel(words.tagName, { exact: true }).fill('موردين الخضار');
    await page.getByRole('button', { name: words.tagSave, exact: true }).click();
    await expect(row('موردين الخضار')).toContainText(words.tagItems[2]);
    await undo(page, words);
    await expect(row(SUPPLIERS)).toContainText(words.tagItems[2]);
    await expect(row('موردين الخضار')).toHaveCount(0);
  });

  /** Opens the merge of «موردين» into «الموردين» and checks its preview. */
  async function openMerge() {
    await row(SUPPLIERS)
      .getByRole('button', { name: words.tagActions(SUPPLIERS) })
      .click();
    await page.getByRole('menuitem', { name: words.tagMerge }).click();
    await page
      .getByTestId('merge-targets')
      .getByRole('button', { name: new RegExp(`#${THE_SUPPLIERS}`) })
      .click();
    await expect(page.getByTestId('merge-moving')).toHaveText(words.mergeMovesTwo);
    await expect(page.getByTestId('merge-total')).toHaveText(words.mergeTotalThree);
  }

  await test.step('[F4.2-AC5] a merge shows what it will do first, and one undo puts everything back', async () => {
    await openMerge();
    await page.getByTestId('merge-ok').click();
    await expect(row(SUPPLIERS)).toHaveCount(0);
    await expect(row(THE_SUPPLIERS)).toContainText(words.tagItems[3]);
    // At once: the toast and its undo close after a few seconds, so the server is read afterwards.
    await undo(page, words);
    await expect(row(SUPPLIERS)).toContainText(words.tagItems[2]);
    await expect(row(THE_SUPPLIERS)).toContainText(words.tagItems[1]);
    await expect
      .poll(() => tagsOnServer(email), { timeout: 15_000 })
      .toEqual([`${THE_SUPPLIERS} 1`, `${SUPPLIERS} 2`]);
  });

  await test.step('[F4.2-AC5] merged again, all items carry the kept tag on the server too', async () => {
    await openMerge();
    await page.getByTestId('merge-ok').click();
    await expect(row(SUPPLIERS)).toHaveCount(0);
    await expect(row(THE_SUPPLIERS)).toContainText(words.tagItems[3]);
    await expect
      .poll(() => tagsOnServer(email), { timeout: 15_000 })
      .toEqual([`${THE_SUPPLIERS} 3`]);
  });

  await test.step('after a reload the synced tags are the same', async () => {
    // The page goes away once nothing waits, not in the middle of its sync (as in sync.spec.ts).
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(row(THE_SUPPLIERS)).toContainText(words.tagItems[3], { timeout: 30_000 });
    await expect(row(SUPPLIERS)).toHaveCount(0);
  });
});

test('project groups: create, put a project in it, order, delete and undo', async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await addProjects(email);

  const groups = page.getByTestId('groups').getByRole('listitem');
  const projects = page.getByTestId('group-projects');
  const MENU = 'تجديد المنيو';

  await test.step("the workspace's projects open its group manager", async () => {
    await openWorkspaces(page, words);
    // Personal is first; the row's own button opens the page.
    await page
      .getByTestId('workspaces-live')
      .getByRole('listitem')
      .first()
      .getByRole('button')
      .first()
      .click();
    await page.getByRole('button', { name: words.manageGroups }).click();
    await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}\/groups$/);
    await expect(page.getByRole('heading', { name: words.projectGroups })).toBeVisible();
    await expect(groups).toHaveText([/الفروع/], { timeout: 30_000 });
  });

  await test.step('a new group goes last, and a project is put in it', async () => {
    await page.getByRole('button', { name: words.newGroup }).click();
    await page.getByLabel(words.groupName, { exact: true }).fill('التسويق');
    await page.getByTestId('group-save').click();
    await expect(groups).toHaveText([/الفروع/, /التسويق/]);
    await projects.getByRole('button', { name: words.groupOf(MENU) }).click();
    await page.getByRole('menuitem', { name: 'التسويق' }).click();
    await expect(projects.getByRole('listitem').filter({ hasText: MENU })).toContainText('التسويق');
  });

  await test.step('a group moves up', async () => {
    await page.getByRole('button', { name: words.groupActions('التسويق') }).click();
    await page.getByRole('menuitem', { name: words.groupMoveUp }).click();
    await expect(groups).toHaveText([/التسويق/, /الفروع/]);
  });

  await test.step('a delete leaves its project without a group, and the undo puts both back', async () => {
    await page.getByRole('button', { name: words.groupActions('الفروع') }).click();
    await page.getByRole('menuitem', { name: words.groupDelete }).click();
    await expect(page.getByText(words.groupDeleteOne)).toBeVisible();
    await page.getByTestId('group-delete-ok').click();
    await expect(groups).toHaveText([/التسويق/]);
    await expect(
      projects.getByRole('listitem').filter({ hasText: 'افتتاح فرع التجمع' }),
    ).toContainText(words.noGroup);
    await undo(page, words);
    await expect(groups).toHaveText([/التسويق/, /الفروع/]);
    await expect(
      projects.getByRole('listitem').filter({ hasText: 'افتتاح فرع التجمع' }),
    ).toContainText('الفروع');
  });
});
