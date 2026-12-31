// SPDX-License-Identifier: AGPL-3.0-only
// DIAGNOSTIC (draft PR only): WebKit's synced rows that never arrive after a reload.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { changeSettings, restartPowerSync } from './stack';
import { newOwner, openSettings, signInByCode } from './steps';

test.beforeAll(restartPowerSync);

function watch(page: Page) {
  const t0 = Date.now();
  const at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  page.on('console', (m) => console.log(`${at()} [console ${m.type()}] ${m.text().slice(0, 400)}`));
  page.on('pageerror', (e) => console.log(`${at()} [pageerror] ${e.message}`));
  page.on('worker', (w) => {
    console.log(`${at()} [worker] ${w.url()}`);
    w.on('console', (m) => console.log(`${at()} [worker console] ${m.text().slice(0, 400)}`));
    w.on('close', () => console.log(`${at()} [worker closed] ${w.url()}`));
  });
  page.on('request', (r) => {
    if (/sync|checkpoint|upload/.test(r.url()))
      console.log(`${at()} [req] ${r.method()} ${r.url()}`);
  });
  page.on('requestfinished', (r) => {
    if (/sync|checkpoint|upload/.test(r.url()))
      console.log(`${at()} [done] ${r.method()} ${r.url()}`);
  });
  page.on('requestfailed', (r) =>
    console.log(`${at()} [failed] ${r.url()} ${r.failure()?.errorText ?? ''}`),
  );
  page.on('websocket', (ws) => {
    console.log(`${at()} [ws open] ${ws.url()}`);
    ws.on('close', () => console.log(`${at()} [ws close] ${ws.url()}`));
    ws.on('socketerror', (e) => console.log(`${at()} [ws error] ${e}`));
  });
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) console.log(`${at()} [nav] ${f.url()}`);
  });
  return async (label: string) => {
    const state = await page
      .evaluate(async () => {
        const locks = await navigator.locks.query();
        const client = (globalThis as Record<string, unknown>)['__dawwenSync'] as
          | {
              db: {
                ready: boolean;
                closed: boolean;
                currentStatus: { toJSON?: () => unknown };
                getAll: (sql: string) => Promise<unknown[]>;
              };
            }
          | undefined;
        const ps = client
          ? {
              ready: client.db.ready,
              closed: client.db.closed,
              status: JSON.stringify(client.db.currentStatus.toJSON?.() ?? client.db.currentStatus),
              crud: client.db.ready
                ? await Promise.race([
                    client.db.getAll('SELECT count(*) AS n FROM ps_crud'),
                    new Promise((r) => setTimeout(() => r('query timed out'), 1000)),
                  ])
                : 'not ready',
            }
          : 'no client';
        return {
          held: locks.held.map((l) => `${l.name}@${(l.clientId ?? '').slice(0, 8)}`),
          pending: locks.pending.map((l) => `${l.name}@${(l.clientId ?? '').slice(0, 8)}`),
          ps,
          idb: (await indexedDB.databases()).map((d) => d.name),
        };
      })
      .catch((e: Error) => ({ error: e.message }));
    console.log(`${at()} [diag ${label}] ${JSON.stringify(state)}`);
  };
}

async function poll(dump: (label: string) => Promise<void>, label: string, seconds: number) {
  for (let i = 0; i < seconds; i += 1) {
    await dump(`${label} +${i}s`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

test('DIAG writes, then reload, then a synced change arrives', async ({
  page,
  words,
  language,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('dawwen.debug_sync', '1'));
  const dump = watch(page);
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openSettings(page, words, 'language');
  const themes = page.getByRole('radiogroup', { name: words.theme });
  for (let i = 0; i < 6; i += 1) {
    await themes.getByRole('radio', { name: i % 2 ? words.darkTheme : words.lightTheme }).click();
  }
  await dump('before reload');
  await page.reload();
  await poll(dump, 'after reload', 8);
  await changeSettings(email, { theme: 'light', locale: language });
  await poll(dump, 'after change', 6);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light', { timeout: 15_000 });
});

test('DIAG quick navigations after sign-in, then a synced change arrives', async ({
  page,
  words,
  language,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('dawwen.debug_sync', '1'));
  const dump = watch(page);
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await page.goto('/settings/language');
  await page.reload();
  await page.reload();
  await poll(dump, 'after reloads', 8);
  await changeSettings(email, { theme: 'dark', locale: language });
  await poll(dump, 'after change', 6);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 15_000 });
});

test('DIAG writes, then goto, then a synced change arrives', async ({ page, words, language }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => localStorage.setItem('dawwen.debug_sync', '1'));
  const dump = watch(page);
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  await changeSettings(email, { theme: 'dark', locale: language });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openSettings(page, words, 'language');
  const themes = page.getByRole('radiogroup', { name: words.theme });
  for (let i = 0; i < 6; i += 1) {
    await themes.getByRole('radio', { name: i % 2 ? words.darkTheme : words.lightTheme }).click();
  }
  await page.goto('/today');
  await poll(dump, 'after goto', 8);
  await changeSettings(email, { theme: 'light', locale: language });
  await poll(dump, 'after change', 6);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light', { timeout: 15_000 });
});
