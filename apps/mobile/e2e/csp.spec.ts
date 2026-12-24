// SPDX-License-Identifier: AGPL-3.0-only
// The production build of the web app under the security policy that the `web` image makes from infra/web/csp.json
// (T0.7-28): PowerSync's worker and its SQLite (WebAssembly) start, a choice made offline stays on the device, and it
// reaches the server once the device is back. `cspGuard` of fixtures.ts fails the test on any violation of the policy.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Csp, resolveCsp, serializeCsp } from '../../../infra/web/csp.ts';
import { expect, test } from './fixtures';
import { API, POWERSYNC, STORAGE } from './ports';
import { changeSettings, losePowerSync, restartPowerSync, themeOnServer } from './stack';
import { newOwner, signInByCode } from './steps';
import { DATABASE, stores } from './storage';

const rules = JSON.parse(
  readFileSync(resolve(__dirname, '../../../infra/web/csp.json'), 'utf8'),
) as Csp;

// After `freshApi` of fixtures.ts, which gave the API new keys.
test.beforeAll(restartPowerSync);

test(`[F0.7-AC13] under the policy of csp.json the database opens and a change made offline syncs`, async ({
  page,
  context,
  words,
  language,
}) => {
  const response = await page.goto('/');
  // The policy of csp.json for the servers of this stack, exactly: nothing in between added or dropped a source.
  const servers = { api: API, sync: POWERSYNC, storage: STORAGE };
  expect(response?.headers()['content-security-policy']).toBe(
    serializeCsp(resolveCsp(rules, servers)),
  );

  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const html = page.locator('html');
  // The stream works: a change of another device arrives.
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // The database opened under the policy, in whichever store the browser offers (T0.5-13).
  const { opfs, indexedDb } = await stores(page);
  expect([...opfs, ...indexedDb]).toContainEqual(expect.stringMatching(DATABASE));

  // Offline: the page reaches no server, and the stream of PowerSync's worker, which `setOffline` leaves open, ends.
  await context.setOffline(true);
  const connection = await losePowerSync();
  try {
    await page
      .getByRole('radiogroup', { name: words.theme })
      .getByRole('radio', { name: words.lightTheme })
      .click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    // An upload would have arrived within this time (the stream took well under a second).
    await page.waitForTimeout(3_000);
    expect(await themeOnServer(email)).toBe('dark');
  } finally {
    await context.setOffline(false);
    await connection.reconnect();
  }

  // Back online, the device uploads the command, and the server's row replaces its own at the next checkpoint.
  await expect.poll(() => themeOnServer(email), { timeout: 30_000 }).toBe('light');
  await page.reload();
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'light');
});
