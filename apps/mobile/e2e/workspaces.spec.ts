// SPDX-License-Identifier: AGPL-3.0-only
// The Workspaces tab (F0.1 AC 1, F4.1, T4.1-05): the workspaces of the tenant reach the browser through PowerSync and
// show in the order of the user, in both directions, and the owner manages them there: what the commands of the page
// change reaches the server. The development stack's own check with the seeded workspaces is tools/scripts/dev-smoke.ts.
import { expect, test } from './fixtures';
import { addWorkspaces, type NewWorkspace, restartPowerSync, workspacesOnServer } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

/** Made up, in both languages, and added out of their order after the Personal workspace (sort key `a0`). */
const WORKSPACES: NewWorkspace[] = [
  {
    name: 'Example Studio',
    nameNorm: 'example studio',
    kind: 'business',
    color: 'blue',
    icon: 'palette',
    sortKey: 'a2',
  },
  {
    name: 'ورشة تجريبية',
    nameNorm: 'ورشه تجريبيه',
    kind: 'business',
    color: 'orange',
    icon: 'hammer',
    sortKey: 'a1',
  },
  {
    name: 'مطبخ تجريبي',
    nameNorm: 'مطبخ تجريبي',
    kind: 'business',
    color: 'green',
    icon: 'utensils',
    sortKey: 'a3',
  },
];

test(`[F0.1-AC1] [F4.1-AC1] a new account has its Personal workspace, and the others of the tenant arrive in their order`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page
    .getByRole('navigation', { name: words.navigation })
    .getByRole('link', { name: words.workspacesTab })
    .click();
  const list = page.getByTestId('workspaces');
  await expect(list.getByRole('heading', { name: words.workspaces })).toBeVisible();
  const rows = list.getByRole('listitem');
  // Sign-up creates it (PERSONAL_WORKSPACE of core), so the first complete sync never shows an empty list. A row also
  // has the name in the other language, such as "Personal".
  await expect(rows).toHaveText([/^شخصي/]);

  await addWorkspaces(email, WORKSPACES);
  await expect(rows).toHaveText([/^شخصي/, /^ورشة تجريبية/, /^Example Studio/, /^مطبخ تجريبي/]);
  await expect(list.getByText(words.noWorkspaces)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
});

test(`[F4.1-AC2] [F4.1-AC5] [F4.1-AC6] the owner creates a business with its look and vocabulary, archives it and restores it`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page
    .getByRole('navigation', { name: words.navigation })
    .getByRole('link', { name: words.workspacesTab })
    .click();
  const list = page.getByTestId('workspaces');
  await expect(list.getByRole('listitem')).toHaveText([/^شخصي/]);

  // A name that is the Personal one after normalization is refused before anything is written.
  await page.getByRole('button', { name: words.newWorkspace }).click();
  await page.getByLabel(words.workspaceName, { exact: true }).fill('شخصى');
  await page.getByRole('button', { name: words.create }).click();
  await expect(page.getByText(words.nameTaken)).toBeVisible();

  const name = 'مقهى تجريبي';
  await page.getByLabel(words.workspaceName, { exact: true }).fill(name);
  await page.getByRole('radio', { name: words.teal }).click();
  await page.getByRole('radio', { name: words.coffee }).click();
  await page.getByLabel(words.word, { exact: true }).fill('المعادي');
  await page.getByRole('radio', { name: words.place }).click();
  await page.getByRole('button', { name: words.addWord }).click();
  await page.getByRole('button', { name: words.create }).click();

  const live = page.getByTestId('workspaces-live').getByRole('listitem');
  await expect(live).toHaveText([/^شخصي/, new RegExp(`^${name}`)]);
  await expect
    .poll(() => workspacesOnServer(email), { timeout: 30_000 })
    .toEqual(['شخصي | green | user | live', `${name} | teal | coffee | المعادي | live`]);

  await page.getByRole('button', { name: `${words.moreAbout} ${name}` }).click();
  await page.getByRole('menuitem', { name: words.archive }).click();
  const archived = page.getByTestId('workspaces-archived');
  await expect(archived.getByRole('heading', { name: words.archived })).toBeVisible();
  await expect(archived.getByText(name)).toBeVisible();
  await expect(live).toHaveText([/^شخصي/]);
  await expect
    .poll(() => workspacesOnServer(email), { timeout: 30_000 })
    .toContain(`${name} | teal | coffee | المعادي | archived`);

  await archived.getByRole('button', { name: words.restore }).click();
  await expect(live).toHaveText([/^شخصي/, new RegExp(`^${name}`)]);
  await expect(page.getByTestId('workspaces-archived')).toHaveCount(0);
  await expect
    .poll(() => workspacesOnServer(email), { timeout: 30_000 })
    .toContain(`${name} | teal | coffee | المعادي | live`);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
});
