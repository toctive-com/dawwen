// SPDX-License-Identifier: AGPL-3.0-only
// Passkeys on the web (T0.4-05) with the virtual authenticator of Chromium's DevTools protocol: the browser's real
// WebAuthn against the real API, with the RP ID `localhost` of the stack. Firefox and WebKit have no such
// authenticator, so the ceremony runs in the Chromium projects only; the files of /.well-known run in all.
import type { CDPSession, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { WEB } from './ports';
import { newOwner, nthCode, openSettings, signInByCode } from './steps';

/** A platform authenticator with a fingerprint reader that always says yes, like Touch ID or Windows Hello. */
async function addAuthenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, id: authenticatorId };
}

test('[T0.4-05] a passkey added after the emailed code signs in again without an email', async ({
  page,
  words,
  language,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium has a virtual authenticator');
  const { cdp, id } = await addAuthenticator(page);
  const email = await newOwner(language);
  await signInByCode(page, words, email);

  await openSettings(page, words, 'account');
  await page.getByRole('button', { name: words.passkeys, exact: true }).click();
  await expect(page).toHaveURL(/\/passkeys$/);
  await expect(page.getByText(words.noPasskey)).toBeVisible();

  // [F0.4-AC13] The first passkey needs Level 1: on the web, a code to the account's email.
  await page.getByRole('button', { name: words.addPasskey }).click();
  await expect(page.getByRole('heading', { name: words.confirmTitle })).toBeVisible();
  await page.getByRole('button', { name: words.sendStepUpCode }).click();
  await page.getByLabel(words.stepUpCode).fill(await nthCode(email, 2));
  await page.getByRole('button', { name: words.confirm, exact: true }).click();
  // Confirmed: a new tap starts WebAuthn, which browsers allow only soon after a tap.
  await expect(page.getByText(words.confirmed)).toBeVisible();
  await page.getByRole('button', { name: words.addPasskey }).click();
  await expect(page.getByText(words.passkeyAdded)).toBeVisible();
  await expect(page.getByText(words.passkey, { exact: true })).toBeVisible();

  // A discoverable credential of the site, kept by the authenticator.
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId: id });
  expect(credentials).toHaveLength(1);
  expect(credentials[0]).toMatchObject({ isResidentCredential: true, rpId: 'localhost' });

  await page.goto('/settings/account');
  await page.getByRole('button', { name: words.signOut, exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);

  // No email: the passkey names its account.
  await page.getByRole('button', { name: words.signInWithPasskey }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
  const [used] = (await cdp.send('WebAuthn.getCredentials', { authenticatorId: id })).credentials;
  expect(used?.signCount).toBeGreaterThan(credentials[0]?.signCount ?? 0);
  // Only the two mails of the sign-in and the step-up: the passkey sent none.
  await expect(nthCode(email, 3)).rejects.toThrow();
});

test('[T0.4-05] the web app serves the app-association files as JSON, without a redirect', async ({
  request,
}) => {
  const apple = await request.get(`${WEB}/.well-known/apple-app-site-association`, {
    maxRedirects: 0,
  });
  expect(apple.status()).toBe(200);
  expect(apple.headers()['content-type']).toMatch(/^application\/json/);
  expect(await apple.json()).toMatchObject({
    webcredentials: { apps: ['TEAMID0000.com.toctive.dawwen'] },
  });

  const android = await request.get(`${WEB}/.well-known/assetlinks.json`, { maxRedirects: 0 });
  expect(android.status()).toBe(200);
  expect(android.headers()['content-type']).toMatch(/^application\/json/);
  expect(await android.json()).toEqual([
    expect.objectContaining({
      target: expect.objectContaining({ package_name: 'com.toctive.dawwen' }),
    }),
  ]);
});
