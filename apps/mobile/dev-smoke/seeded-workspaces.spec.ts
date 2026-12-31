// SPDX-License-Identifier: AGPL-3.0-only
// F0.1 AC 1 on the stack of `pnpm dev`: the sample owner of `pnpm db:seed` signs in with the code that the API prints
// (no mail service in development) and sees the three seeded workspaces, in Arabic, from right to left.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** The account of packages/db/src/seed.ts. */
const OWNER = 'owner@example.com';
/** Its workspaces, in their order. A row also shows the name in the other language and a menu, after the name. */
const SEEDED = [/^مطعم زايد/, /^Toctive/, /^شخصي/];

/** The code of the last mail to `to` in the output of `pnpm dev`, where createConsoleMailer of the API prints it. */
function lastCode(log: string, to: string): string | undefined {
  const start = log.lastIndexOf(`--- Email to ${to}:`);
  if (start < 0) return undefined;
  return /\b(\d{6})\b/.exec(log.slice(start, start + 4_000))?.[1];
}

test('[F0.1-AC1] the sample owner sees the seeded Arabic workspaces on the web app of pnpm dev', async ({
  page,
}) => {
  const logFile = process.env['DEV_LOG'] as string | undefined;
  if (!logFile) throw new Error('Run this through `pnpm dev:smoke`, which sets DEV_LOG');
  const before = lastCode(readFileSync(logFile, 'utf8'), OWNER);

  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByLabel('البريد الإلكتروني').fill(OWNER);
  await page.getByRole('button', { name: 'إرسال الرابط' }).click();
  await expect(page.getByLabel('الكود (6 أرقام)')).toBeVisible();

  let code: string | undefined;
  await expect
    .poll(() => {
      code = lastCode(readFileSync(logFile, 'utf8'), OWNER);
      return code !== undefined && code !== before;
    })
    .toBe(true);
  await page.getByLabel('الكود (6 أرقام)').fill(code ?? '');
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);

  // The Workspaces tab, from the sidebar of the wide window (E4 F4.7).
  await page
    .getByRole('navigation', { name: 'التنقل' })
    .getByRole('link', { name: 'الشغل' })
    .click();
  const list = page.getByTestId('workspaces');
  await expect(list.getByRole('heading', { name: 'مساحات الشغل' })).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveText(SEEDED);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
});
