// SPDX-License-Identifier: AGPL-3.0-only
// The production build of the web app under the security policy that the `web` image makes from infra/web/csp.json
// (T0.7-28): PowerSync's worker and its SQLite (WebAssembly) start, a choice made offline stays on the device, and it
// reaches the server once the device is back. `cspGuard` of fixtures.ts fails the test on any violation of the policy.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type Csp, resolveCsp, serializeCsp, withReportUri } from '../../../infra/web/csp.ts';
import { readCspReports } from './csp-reports';
import { expect, test } from './fixtures';
import { API, CSP_REPORTS, POWERSYNC, STORAGE } from './ports';
import { changeSettings, losePowerSync, restartPowerSync, themeOnServer } from './stack';
import { newOwner, signInByCode } from './steps';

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
  // The policy of csp.json for the servers of this stack, exactly: nothing in between added or dropped a source. Only
  // the place for reports is the stack's own.
  const servers = { api: API, sync: POWERSYNC, storage: STORAGE };
  expect(response?.headers()['content-security-policy']).toBe(
    serializeCsp(withReportUri(resolveCsp(rules, servers), CSP_REPORTS)),
  );

  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const html = page.locator('html');
  // The stream works: a change of another device arrives.
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const databases = await page.evaluate(async () =>
    (await indexedDB.databases()).map(({ name }) => name),
  );
  expect(databases).toContainEqual(expect.stringMatching(/^dawwen-[\w-]+\.db$/));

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

test(`[F0.7-AC13] a violation inside a worker, which no page hears, still fails the check`, async ({
  page,
  cspGuard,
}) => {
  // Other hosts, not paths: a report may name only the origin of what was refused.
  const dedicated = 'https://worker.example.com';
  const shared = 'https://shared-worker.example.com';
  cspGuard.excuse(dedicated);
  cspGuard.excuse(shared);
  await page.goto('/');
  const heardByPage = await page.evaluate(
    ([dedicated, shared]) => {
      let heard = false;
      document.addEventListener('securitypolicyviolation', () => {
        heard = true;
      });
      const url = (code: string) =>
        URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      const tries = [
        new Promise<void>((done) => {
          const worker = new Worker(
            url(`fetch('${dedicated}').catch(() => postMessage('refused'))`),
          );
          worker.onmessage = () => done();
        }),
      ];
      if (typeof SharedWorker !== 'undefined') {
        const code = `onconnect = ({ ports: [port] }) => fetch('${shared}').catch(() => port.postMessage('refused'))`;
        const worker = new SharedWorker(url(code));
        tries.push(new Promise<void>((done) => (worker.port.onmessage = () => done())));
      }
      return Promise.all(tries).then(
        () => new Promise<boolean>((done) => setTimeout(() => done(heard), 500)),
      );
    },
    [dedicated, shared],
  );
  expect(heardByPage).toBe(false);
  const hasShared = await page.evaluate(() => typeof SharedWorker !== 'undefined');
  const reported = async () =>
    (await readCspReports()).map(({ blocked }) => blocked.replace(/\/$/, ''));
  await expect
    .poll(reported, { timeout: 10_000 })
    .toEqual(expect.arrayContaining(hasShared ? [dedicated, shared] : [dedicated]));
});
