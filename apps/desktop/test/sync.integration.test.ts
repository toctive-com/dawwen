// SPDX-License-Identifier: AGPL-3.0-only
// Sync in the real desktop app (T0.5-13, SPIKE-01 desktop leg): sign in, then a change of the account on the server
// reaches the window through PowerSync's worker, and the database lies in the app's data directory. Needs the API and
// PowerSync of `pnpm dev` on this computer, so it runs only with DESKTOP_E2E_SYNC=1 (docs/desktop.md).
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type RunningApp, startApp } from './driver.ts';

const API_LOG = process.env['DESKTOP_E2E_API_LOG'];
const ROOT = resolve(import.meta.dirname, '../../..');
/** The Postgres container of `pnpm dev` (infra/compose/compose.dev.yml). */
const POSTGRES = 'dawwen-dev-postgres-1';

const email = `desktop-${String(Date.now())}@example.com`;

/** The code of the first mail to `email` in the log of the API, which development prints (createConsoleMailer). */
function codeOf(to: string): string | undefined {
  if (!API_LOG) throw new Error('DESKTOP_E2E_API_LOG names the file with the output of the API');
  const log = readFileSync(API_LOG, 'utf8');
  const start = log.indexOf(`--- Email to ${to}:`);
  if (start < 0) return undefined;
  return /\b(\d{6})\b/.exec(log.slice(start, log.indexOf('---', start + 4)))?.[1];
}

function psql(sql: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      POSTGRES,
      'psql',
      '--username=postgres',
      '--dbname=dawwen',
      '--no-align',
      '--tuples-only',
      `--command=${sql}`,
    ],
    { encoding: 'utf8' },
  ).trim();
}

/** Signs out a session that an earlier run left in the keyring, and waits for the page of sign-in. */
async function signOut({ browser }: RunningApp): Promise<void> {
  const email = browser.$('[data-testid="sign-in-email"]');
  const out = browser.$('[data-testid="sign-out"]');
  await browser.waitUntil(async () => (await email.isExisting()) || (await out.isExisting()), {
    timeout: 30_000,
  });
  if (await out.isExisting()) await out.click();
  await email.waitForExist({ timeout: 30_000 });
}

/**
 * Keeps what the page prints from now on, for `printedBy`, and the violations of the security policy, for
 * `violationsOf`. Installed before sign-in, so it sees everything that sync does in the window: the worker, its
 * WebAssembly (which fails the theme check if refused) and the stream, which runs in the page without a shared worker.
 * What the app does before sign-in is the launch smoke's (app.integration.test.ts).
 */
async function keepConsole({ browser }: RunningApp): Promise<void> {
  await browser.execute(() => {
    const kept: string[] = [];
    const violations: string[] = [];
    Object.assign(window, { printed: kept, violations });
    for (const level of ['info', 'warn', 'error'] as const) {
      const original = console[level].bind(console);
      console[level] = (...args: unknown[]) => {
        kept.push(`${level} ${args.map(String).join(' ')}`.slice(0, 500));
        original(...args);
      };
    }
    window.addEventListener('unhandledrejection', ({ reason }) =>
      kept.push(`rejection ${String(reason)}`),
    );
    document.addEventListener('securitypolicyviolation', (event) => {
      const violation = `${event.effectiveDirective} ${event.blockedURI}`;
      violations.push(violation);
      kept.push(`csp ${violation}`);
    });
  });
}

async function printedBy({ browser }: RunningApp): Promise<string> {
  return (await browser.execute(() => (window as unknown as { printed: string[] }).printed)).join(
    '\n',
  );
}

async function violationsOf({ browser }: RunningApp): Promise<string[]> {
  return browser.execute(() => (window as unknown as { violations: string[] }).violations);
}

function files(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' });
}

describe.skipIf(process.env['DESKTOP_E2E_SYNC'] !== '1')('sync', () => {
  let app: RunningApp | undefined;
  beforeAll(async () => {
    execFileSync(
      'pnpm',
      [
        '--silent',
        'dawwen',
        'admin:bootstrap',
        `--email=${email}`,
        '--locale=ar',
        '--timezone=Africa/Cairo',
      ],
      { cwd: ROOT, stdio: 'inherit' },
    );
    app = await startApp();
  }, 180_000);
  afterAll(async () => {
    // The session is in the system keyring, which outlives the app's temporary data directory.
    if (app) await signOut(app).catch(console.warn);
    await app?.close();
  }, 60_000);

  test('[T0.5-13] PowerSync starts in the window, keeps its database in the app data directory, and streams', async () => {
    const running = app;
    if (!running) throw new Error('The app did not start');
    const { browser, dataHome } = running;
    await signOut(running);
    await keepConsole(running);
    await browser.$('[data-testid="sign-in-email"]').setValue(email);
    await browser.$('[data-testid="sign-in-send"]').click();
    let code: string | undefined;
    await browser.waitUntil(() => (code = codeOf(email)) !== undefined, { timeout: 15_000 });
    await browser.$('[data-testid="sign-in-code"]').setValue(code ?? '');
    await browser.$('[data-testid="sign-in-submit"]').click();
    await browser.$('[data-testid="sign-out"]').waitForExist({ timeout: 30_000 });

    const theme = () =>
      browser.execute(() => document.documentElement.dataset['theme'] ?? 'system');
    const sql = `UPDATE user_settings SET theme = 'dark', updated_at = now() WHERE user_id = (SELECT id FROM users WHERE email = '${email}')`;
    expect(psql(sql)).toBe('UPDATE 1');
    await browser
      .waitUntil(async () => (await theme()) === 'dark', {
        timeout: 30_000,
        timeoutMsg: 'The theme of the account did not reach the window',
      })
      .catch(async (error: unknown) => {
        // The refusals of WebKit (a worker, the CSP) reach only the console of the page.
        console.log(await printedBy(running));
        throw error;
      });

    if (process.platform === 'linux') {
      // WebKitGTK has no OPFS: the database is in IndexedDB, in the folder of the app below XDG_DATA_HOME.
      const stored = files(join(dataHome, 'com.toctive.dawwen'));
      expect(stored).toContainEqual(
        expect.stringMatching(
          /^databases\/indexeddb\/v1\/tauri_localhost_0\/\w+\/IndexedDB\.sqlite3$/,
        ),
      );
    }
    // Sync ran under the desktop's policy without a single refusal (T0.7-28 checks the launch the same way).
    expect(await violationsOf(running)).toEqual([]);
  }, 120_000);
});
