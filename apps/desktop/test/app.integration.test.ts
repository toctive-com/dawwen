// SPDX-License-Identifier: AGPL-3.0-only
// Opens the real app and looks at its window. Run `pnpm app:build:e2e` first (docs/desktop.md).
import { mkdirSync, readFileSync } from 'node:fs';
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
  // A new installation has no session, so the app asks to sign in first.
  const heading = browser.$('[role="heading"]');
  expect(await heading.getText()).toBe('تسجيل الدخول');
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

test('the language changes while the window is open, and stays after a new start', async () => {
  const { browser } = open();
  const look = () =>
    browser.execute(() => {
      const title = document.querySelector('[role="heading"]');
      const { dir, lang } = document.documentElement;
      return {
        dir,
        lang,
        title: title?.textContent,
        direction: title && getComputedStyle(title).direction,
      };
    });
  // As if somebody chose it in another window: the settings are not there yet.
  const choose = (locale: string) =>
    browser.execute((newValue) => {
      localStorage.setItem('dawwen.locale', newValue);
      window.dispatchEvent(new StorageEvent('storage', { key: 'dawwen.locale', newValue }));
    }, locale);
  const arabic = { dir: 'rtl', lang: 'ar', title: 'تسجيل الدخول', direction: 'rtl' };
  const english = { dir: 'ltr', lang: 'en', title: 'Sign in', direction: 'ltr' };
  try {
    expect(await look()).toEqual(arabic);
    await choose('en');
    await expect.poll(look, { timeout: 5000 }).toEqual(english);
    // The old page can still answer for a moment, and it is English too.
    await browser.execute(() => {
      document.documentElement.dataset['old'] = 'yes';
      // After the answer: on Windows a page that goes away at once never answers.
      window.setTimeout(() => {
        window.location.reload();
      }, 100);
    });
    await setTimeout(1000);
    const isNew = () =>
      browser.execute(
        () =>
          document.documentElement.dataset['old'] === undefined &&
          document.querySelector('[role="heading"]') !== null,
      );
    await expect.poll(() => isNew().catch(() => false), { timeout: 30_000 }).toBe(true);
    expect(await look()).toEqual(english);
    await choose('ar');
    await expect.poll(look, { timeout: 5000 }).toEqual(arabic);
  } finally {
    // For the tests after this one, and a Mac keeps it for the next run.
    await choose('ar');
    await browser.execute(() => {
      localStorage.removeItem('dawwen.locale');
    });
  }
}, 60_000);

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

/** The violations of the security policy that the app had, kept by `with_csp_reports` of lib.rs (feature `e2e`). */
interface CspReport {
  directive: string;
  blocked: string;
}
const CSP_REPORTS = 'dawwen.e2e.csp';
const cspReports = () =>
  open().browser.execute(
    (key) => JSON.parse(sessionStorage.getItem(key) ?? '[]') as CspReport[],
    CSP_REPORTS,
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
  // Kept like every other violation: this one was on purpose, so the last test must not count it.
  const reports = await cspReports();
  expect(reports).toContainEqual({ directive: 'connect-src', blocked: 'https://example.com/' });
  await open().browser.execute(
    (key, rest) => {
      sessionStorage.setItem(key, JSON.stringify(rest));
    },
    CSP_REPORTS,
    reports.filter(({ blocked: address }) => address !== 'https://example.com/'),
  );
});

test('the web view reaches only the entries of the app in the keychain of the system', async () => {
  const found = await open().browser.execute(async () => {
    const { invoke } = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args: object) => Promise<unknown> };
      }
    ).__TAURI_INTERNALS__;
    const attempt = (command: string, args: object) =>
      invoke(command, args).then(
        (value) => ({ value }),
        (error: unknown) => ({ error: String(error) }),
      );
    const other = await attempt('keychain_read', { name: 'other' });
    // A computer with the app installed has a real id here: it is put back afterwards.
    const before = await attempt('keychain_read', { name: 'device' });
    const written = await attempt('keychain_write', { name: 'device', value: 'e2e' });
    const after = await attempt('keychain_read', { name: 'device' });
    const kept = 'value' in before && typeof before.value === 'string' ? before.value : undefined;
    await (kept === undefined
      ? attempt('keychain_delete', { name: 'device' })
      : attempt('keychain_write', { name: 'device', value: kept }));
    return { other, written, after };
  });
  expect(found.other).toEqual({ error: 'unknown entry' });
  if ('error' in found.written) {
    // Linux without a Secret Service, as on CI: the app keeps the session in memory instead (docs/desktop.md).
    expect(process.platform).toBe('linux');
    expect(found.written.error).toBe('unavailable');
  } else {
    expect(found.after).toEqual({ value: 'e2e' });
  }
});

test('[T0.7-10] the updater keeps its channel and installs nothing without the updater key', async () => {
  const config = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../src-tauri/tauri.conf.json'), 'utf8'),
  ) as { plugins: { updater: { pubkey: string } } };
  const found = await open().browser.execute(async () => {
    const { invoke } = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args?: object) => Promise<unknown> };
      }
    ).__TAURI_INTERNALS__;
    const attempt = (command: string, args?: object) =>
      invoke(command, args).then(
        (value) => ({ value }),
        (error: unknown) => ({ error: String(error) }),
      );
    const first = await attempt('updater_channel');
    await attempt('updater_set_channel', { channel: 'beta' });
    const chosen = await attempt('updater_channel');
    const unknown = await attempt('updater_set_channel', { channel: 'nightly' });
    // A computer with the app installed may have chosen a channel: it is put back.
    const kept = 'value' in first ? first.value : 'stable';
    await attempt('updater_set_channel', { channel: kept });
    const check = await attempt('updater_check');
    const download = await attempt('updater_download');
    const install = await attempt('updater_install');
    return { first, chosen, unknown, check, download, install };
  });
  expect(['stable', 'beta']).toContain('value' in found.first ? found.first.value : found.first);
  expect(found.chosen).toEqual({ value: 'beta' });
  expect(found.unknown).toEqual({ error: 'unknown channel' });
  // Until the owner adds the public key (docs/desktop.md, "Updates"), no build looks for an update at all.
  if (config.plugins.updater.pubkey === '') expect(found.check).toEqual({ error: 'off' });
  // A test build is no installer; Tauri counts every build on macOS as an app bundle, which then has nothing to install.
  const nothing = { error: process.platform === 'darwin' ? 'nothing to install' : 'manual' };
  expect(found.download).toEqual(nothing);
  expect(found.install).toEqual(nothing);
});

// Last: everything the tests above made the app do. They run before sign-in, so PowerSync's worker, its WebAssembly and
// its WebSocket do not run here. The desktop test with sync running comes with T0.5-13: opt-in (`DESKTOP_E2E_SYNC=1`),
// not in CI, and it asserts that the app recorded no violation either.
test('[F0.7-AC13] the app ran without a violation of the security policy', async () => {
  expect(await cspReports()).toEqual([]);
});
