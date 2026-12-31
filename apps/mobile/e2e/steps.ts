// SPDX-License-Identifier: AGPL-3.0-only
// Steps of signing in that several specs take: a new owner, the mails to it, the first page of sign-in.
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

/** The text of the `nth` mail to `email`, once it has arrived. */
async function nthText(email: string, nth: number): Promise<string> {
  let text = '';
  await expect
    .poll(async () => {
      const mails = await mailsTo(email);
      text = mails[nth - 1]?.text ?? '';
      return mails.length;
    })
    .toBeGreaterThanOrEqual(nth);
  return text;
}

/** The code and the link of the `nth` mail to `email`, once it has arrived. */
export async function nthMail(email: string, nth = 1): Promise<{ code: string; link: string }> {
  const text = await nthText(email, nth);
  const code = /\b(\d{6})\b/.exec(text)?.[1];
  const link = new RegExp(`(${WEB}/auth/verify#t=[\\w-]{43})`).exec(text)?.[1];
  if (!code || !link) throw new Error('The mail has no code or link');
  return { code, link };
}

/** The code of the `nth` mail to `email`, such as the code of a step-up, which has no link. */
export async function nthCode(email: string, nth: number): Promise<string> {
  const code = /\b(\d{6})\b/.exec(await nthText(email, nth))?.[1];
  if (!code) throw new Error('The mail has no code');
  return code;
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

/** Signs `email` in with the code of its first mail and waits for Today. */
export async function signInByCode(page: Page, words: Words, email: string) {
  await askForMail(page, words, email);
  const { code } = await nthMail(email);
  await page.getByLabel(words.code).fill(code);
  await page.getByRole('button', { name: words.submit, exact: true }).click();
  await expect(page.getByRole('heading', { name: words.today, exact: true })).toBeVisible();
}

/**
 * أنا → الإعدادات, from the sidebar of the desktop-sized window of every project (E4 F4.7), then a section from the list
 * beside it (F0.9, T0.9-01): Account has sign-out and passkeys, Language & region the theme.
 */
export async function openSettings(page: Page, words: Words, section: 'account' | 'language') {
  await page
    .getByRole('navigation', { name: words.navigation, exact: true })
    .getByRole('link', { name: words.settings, exact: true })
    .click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: words.settings, exact: true })).toBeVisible();
  const title = section === 'account' ? words.accountSection : words.languageSection;
  // A row is named by its title and its summary, so it is found by its id, not by a part of its name.
  await page
    .getByRole('list', { name: words.settingsSections, exact: true })
    .getByTestId(`settings-row-${section}`)
    .getByRole('button')
    .click();
  await expect(page).toHaveURL(new RegExp(`/settings/${section}$`));
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}
