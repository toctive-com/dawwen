// SPDX-License-Identifier: AGPL-3.0-only
// The workspace list of the home screen (F0.1 AC 1): the workspaces of the tenant reach the browser through PowerSync and
// show in the order of the user, in both directions. The development stack's own check with the seeded workspaces is
// tools/scripts/dev-smoke.ts.
import { expect, test } from './fixtures';
import { addWorkspaces, type NewWorkspace, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

/** Made up, in both languages, and added out of their order. */
const WORKSPACES: NewWorkspace[] = [
  { name: 'Example Studio', kind: 'business', color: 'blue', icon: 'palette', sortKey: 'a1' },
  { name: 'ورشة تجريبية', kind: 'business', color: 'orange', icon: 'hammer', sortKey: 'a0' },
  { name: 'البيت', kind: 'personal', color: 'green', icon: 'house', sortKey: 'a2' },
];

test(`[F0.1-AC1] a new account has no workspaces, and the ones of the tenant arrive in their order`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const list = page.getByTestId('workspaces');
  await expect(list.getByRole('heading', { name: words.workspaces })).toBeVisible();
  // Shown only after the first complete sync: until then the list loads.
  await expect(list.getByText(words.noWorkspaces)).toBeVisible();

  await addWorkspaces(email, WORKSPACES);
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveText(['ورشة تجريبية', 'Example Studio', 'البيت']);
  await expect(list.getByText(words.noWorkspaces)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
});
