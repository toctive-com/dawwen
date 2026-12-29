// SPDX-License-Identifier: AGPL-3.0-only
// The workspace list of the home screen (F0.1 AC 1): the workspaces of the tenant reach the browser through PowerSync and
// show in the order of the user, in both directions. The development stack's own check with the seeded workspaces is
// tools/scripts/dev-smoke.ts.
import { expect, test } from './fixtures';
import { addWorkspaces, type NewWorkspace, restartPowerSync } from './stack';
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
  // Sign-up creates it (PERSONAL_WORKSPACE of core), so the first complete sync never shows an empty list.
  await expect(rows).toHaveText(['شخصي']);

  await addWorkspaces(email, WORKSPACES);
  await expect(rows).toHaveText(['شخصي', 'ورشة تجريبية', 'Example Studio', 'مطبخ تجريبي']);
  await expect(list.getByText(words.noWorkspaces)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
});
