// SPDX-License-Identifier: AGPL-3.0-only
// A new owner and the way in: the mail that the API prints in its log, where stack.ts reads it.
import type { Page } from '@playwright/test';
import { expect } from './fixtures';
import type { Language, Words } from './languages';
import { WEB } from './ports';
import { addOwner, mailsTo } from './stack';

let users = 0;

/** A new owner, in a tenant of its own, for each test. */
export async function newOwner(language: Language): Promise<string> {
  users += 1;
  const email = `owner-${String(users)}-${String(Date.now())}@example.com`;
  await addOwner(email, language);
  return email;
}

/** The code and the link of the `nth` mail to `email`, once it has arrived. */
export async function nthMail(email: string, nth = 1): Promise<{ code: string; link: string }> {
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

export async function askForMail(page: Page, words: Words, email: string) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { name: words.title })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
  await page.getByLabel(words.email).fill(email);
  await page.getByRole('button', { name: words.send }).click();
  await expect(page.getByLabel(words.code)).toBeVisible();
}

/** Signs in with the emailed code and waits for the home screen. */
export async function signIn(page: Page, words: Words, email: string): Promise<void> {
  await askForMail(page, words, email);
  const { code } = await nthMail(email);
  await page.getByLabel(words.code).fill(code);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page.getByRole('heading', { name: words.home })).toBeVisible();
}
