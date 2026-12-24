// SPDX-License-Identifier: AGPL-3.0-only
// Sign-in on the web with the emailed code and link (F0.4), in each language and browser engine of
// playwright.config.ts. The API prints its mails in its log, where stack.ts reads them.
import type { Browser, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { Language, Words } from './languages';
import { API, WEB } from './ports';
import { addOwner, mailsTo } from './stack';

let users = 0;

/** A new owner, in a tenant of its own, for each test. */
async function newOwner(language: Language): Promise<string> {
  users += 1;
  const email = `owner-${String(users)}-${String(Date.now())}@example.com`;
  await addOwner(email, language);
  return email;
}

/** The code and the link of the `nth` mail to `email`, once it has arrived. */
async function nthMail(email: string, nth = 1): Promise<{ code: string; link: string }> {
  let text = '';
  await expect
    .poll(async () => {
      const mails = await mailsTo(email);
      text = mails[nth - 1]?.text ?? '';
      return mails.length;
    })
    .toBeGreaterThanOrEqual(nth);
  const code = /\b(\d{6})\b/.exec(text)?.[1];
  const link = new RegExp(`(${WEB}/auth/verify#t=[\\w-]{43})`).exec(text)?.[1];
  if (!code || !link) throw new Error('The mail has no code or link');
  return { code, link };
}

async function askForMail(page: Page, words: Words, email: string) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { name: words.title })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  await page.getByLabel(words.email).fill(email);
  await page.getByRole('button', { name: words.send }).click();
  await expect(page.getByLabel(words.code)).toBeVisible();
}

const inBrowser = async (browser: Browser, locale: string) => {
  const context = await browser.newContext({ locale });
  return { context, page: await context.newPage() };
};

test(`[F0.4-AC7] the emailed code signs in on the browser that asked`, async ({
  page,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await askForMail(page, words, email);
  const { code } = await nthMail(email);

  const wrong = code === '000000' ? '111111' : '000000';
  await page.getByLabel(words.code).fill(wrong);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page.getByText(words.wrongCode)).toBeVisible();

  await page.getByLabel(words.code).fill(code);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();

  // The refresh token is an HttpOnly cookie of the API: no script of the page can read it.
  const cookies = await page.context().cookies(API);
  expect(cookies.find(({ name }) => name === '__Host-dawwen_rt')).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Strict',
  });
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    cookies.find(({ name }) => name === '__Host-dawwen_rt')?.value ?? 'none',
  );

  // [F0.4-AC1] A new start refreshes with the cookie, without the sign-in page.
  await page.reload();
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: words.signOut }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test(`[F0.4-AC12] the link signs in after the tap, never on opening`, async ({
  page,
  request,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await askForMail(page, words, email);
  const { link } = await nthMail(email);

  // A mail scanner fetches the page any number of times.
  for (let scan = 0; scan < 3; scan += 1) expect((await request.get(link)).ok()).toBe(true);
  await page.goto(link);
  const tap = page.getByRole('button', { name: words.submit, exact: true });
  await expect(tap).toBeVisible();
  // The token left the address bar and the history.
  await expect(page).toHaveURL(/\/auth\/verify$/);

  await tap.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();

  // Used once: a second tap from another browser is refused.
  const other = await inBrowser(page.context().browser()!, words.locale);
  await other.page.goto(link);
  await other.page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(other.page.getByText(words.linkUsed)).toBeVisible();
  await other.context.close();
});

test(`[F0.4-AC7] a code typed in another browser is refused, a link works in a third`, async ({
  page,
  browser,
  words,
  language,
}) => {
  const email = await newOwner(language);
  await askForMail(page, words, email);
  const { code, link } = await nthMail(email);

  // The other browser has no nonce of this request, so even the right code fails.
  const other = await inBrowser(browser, words.locale);
  await askForMail(other.page, words, email);
  const second = await nthMail(email, 2);
  expect(second.code).not.toBe(code);
  await page.getByLabel(words.code).fill(second.code);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page.getByText(words.wrongCode)).toBeVisible();

  // The first link ended with the second request. The second works on a device that asked for nothing.
  await page.goto(link);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page.getByText(words.linkUsed)).toBeVisible();
  const third = await inBrowser(browser, words.locale);
  await third.page.goto(second.link);
  await third.page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(third.page.getByRole('heading', { name: words.home })).toBeVisible();
  await Promise.all([other.context.close(), third.context.close()]);
});
