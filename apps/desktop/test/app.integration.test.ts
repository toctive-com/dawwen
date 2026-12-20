// SPDX-License-Identifier: AGPL-3.0-only
// Opens the real app and looks at its window. Run `pnpm app:build:e2e` first (docs/desktop.md).
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type RunningApp, startApp } from './driver.ts';

let app: RunningApp | undefined;
beforeAll(async () => {
  app = await startApp();
  await app.browser.$('[role="heading"]').waitForExist({ timeout: 30_000 });
}, 120_000);
afterAll(async () => {
  if (!app) return;
  const pictures = resolve(import.meta.dirname, '../src-tauri/target/e2e');
  mkdirSync(pictures, { recursive: true });
  await app.browser.saveScreenshot(resolve(pictures, 'window.png')).catch(console.warn);
  await app.close();
}, 60_000);

function open(): RunningApp {
  if (!app) throw new Error('The app did not start');
  return app;
}
const address = () => open().browser.execute(() => window.location.href);

test('the window opens in Arabic, from right to left, with our font and layout', async () => {
  const { browser } = open();
  const heading = browser.$('[role="heading"]');
  expect(await heading.getText()).toBe('دوّن');
  const found = await browser.execute(async () => {
    await document.fonts.ready;
    const title = document.querySelector('[role="heading"]');
    if (!title) throw new Error('No title');
    const { left, right, top, height } = title.getBoundingClientRect();
    return {
      direction: getComputedStyle(title).direction,
      fonts: [...document.fonts].filter(({ status }) => status === 'loaded').map((f) => f.family),
      fromCentre: Math.abs((left + right) / 2 - window.innerWidth / 2),
      isVisible: height > 0 && top > 0 && top < window.innerHeight,
    };
  });
  expect(found.direction).toBe('rtl');
  expect(found.fonts.join()).toContain('IBM Plex Sans Arabic');
  expect(found.fromCentre).toBeLessThan(2);
  expect(found.isVisible).toBe(true);
});

test(
  '[F0.7-AC11] the window stays in the app and reads no files',
  { timeout: 30_000 },
  async () => {
    const { browser } = open();
    const home = await address();
    for (const url of ['https://example.com/', 'data:text/html,hello', 'http://localhost:3000/']) {
      await browser.execute((to) => {
        window.location.href = to;
      }, url);
      // A browser shows the new address only after the first answer of the site.
      await setTimeout(2000);
      expect(await address()).toBe(home);
    }
    expect(await browser.execute(() => window.open('https://example.com/') === null)).toBe(true);
    expect(await browser.getWindowHandles()).toHaveLength(1);

    const refusals = await browser.execute(async () => {
      const { invoke } = (
        window as unknown as {
          __TAURI_INTERNALS__: { invoke: (command: string, args: object) => Promise<unknown> };
        }
      ).__TAURI_INTERNALS__;
      const commands: [string, object][] = [
        ['plugin:fs|read_text_file', { path: '/etc/hosts' }],
        ['plugin:shell|open', { path: 'https://example.com' }],
        ['plugin:window|create', { options: { label: 'second' } }],
        ['plugin:webview|create_webview_window', { options: { label: 'second' } }],
      ];
      return Promise.all(
        commands.map(([command, args]) =>
          invoke(command, args).then(
            () => `${command} worked`,
            () => 'refused',
          ),
        ),
      );
    });
    expect(refusals).toEqual(['refused', 'refused', 'refused', 'refused']);
  },
);

test('the rules of csp.json are in force', async () => {
  const blocked = await open().browser.execute(
    () =>
      new Promise<string>((done) => {
        document.addEventListener(
          'securitypolicyviolation',
          ({ effectiveDirective }) => done(effectiveDirective),
          { once: true },
        );
        fetch('https://example.com/').catch(() => window.setTimeout(() => done('none'), 1000));
      }),
  );
  expect(blocked).toBe('connect-src');
});
