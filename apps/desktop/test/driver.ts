// SPDX-License-Identifier: AGPL-3.0-only
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { type Browser, remote } from 'webdriverio';

const exe = process.platform === 'win32' ? 'dawwen-desktop.exe' : 'dawwen-desktop';
/** Made by `pnpm app:build:e2e`; with `--target`, CI names the file. */
const BINARY = resolve(
  process.env['DESKTOP_E2E_BINARY'] ??
    resolve(import.meta.dirname, '../src-tauri/target/release', exe),
);
const START_MS = 45_000;
const STOP_MS = 10_000;
const ANSWER_MS = 15_000;

export interface RunningApp {
  browser: Browser;
  /** `XDG_DATA_HOME` of the app on Linux: the web view keeps its storage in `com.toctive.dawwen/` below it. */
  dataHome: string;
  close: () => Promise<void>;
}

/**
 * Starts the real app in Arabic and connects to the WebDriver server inside it. Its data directory is empty, but not
 * on macOS, where an app cannot be given another one.
 */
export async function startApp(): Promise<RunningApp> {
  if (!existsSync(BINARY)) throw new Error(`${BINARY} is missing: run pnpm app:build:e2e first`);
  const port = await freePort();
  const home = mkdtempSync(join(tmpdir(), 'dawwen-e2e-'));
  const app = spawn(BINARY, process.platform === 'darwin' ? ['-AppleLanguages', '(ar-EG)'] : [], {
    stdio: 'inherit',
    env: {
      ...process.env,
      TAURI_WEBDRIVER_PORT: String(port),
      // Linux, where the system must have this language (docs/desktop.md).
      LC_ALL: 'ar_EG.UTF-8',
      XDG_DATA_HOME: home,
      XDG_CACHE_HOME: home,
      ...(process.platform === 'win32'
        ? { DAWWEN_E2E_LANGUAGE: 'ar-EG', WEBVIEW2_USER_DATA_FOLDER: home }
        : {}),
    },
  });
  const stop = async () => {
    if (app.exitCode === null && app.signalCode === null) {
      const exited = once(app, 'exit');
      app.kill();
      await Promise.race([exited, setTimeout(STOP_MS, undefined, { ref: false })]);
      app.kill('SIGKILL');
      await exited;
    }
    // On Windows the web view can hold its files a little longer.
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };
  try {
    await serverOf(app, port);
    const browser = await connect(port);
    return {
      browser,
      dataHome: home,
      close: async () => {
        await browser.deleteSession().catch(() => undefined);
        await stop();
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** The server is there before the window, and refuses a session until then. */
async function connect(port: number): Promise<Browser> {
  const end = Date.now() + START_MS;
  for (;;) {
    try {
      return await remote({
        hostname: '127.0.0.1',
        port,
        logLevel: 'silent',
        // So that an app that hangs is stopped within the time of the hooks of the tests.
        connectionRetryTimeout: ANSWER_MS,
        connectionRetryCount: 0,
        capabilities: { browserName: 'tauri', 'wdio:enforceWebDriverClassic': true },
      });
    } catch (error) {
      const hasNoWindow = error instanceof Error && error.message.includes('No window');
      if (!hasNoWindow || Date.now() > end) throw error;
      await setTimeout(250);
    }
  }
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  server.close();
  await once(server, 'close');
  if (address === null || typeof address === 'string') throw new Error('No free port');
  return address.port;
}

async function serverOf(app: ChildProcess, port: number): Promise<void> {
  const end = Date.now() + START_MS;
  while (Date.now() < end) {
    if (app.exitCode !== null || app.signalCode !== null) {
      throw new Error(`The app stopped with ${app.exitCode ?? app.signalCode}`);
    }
    const isReady = await fetch(`http://127.0.0.1:${port}/status`, {
      signal: AbortSignal.timeout(1000),
    }).then(
      ({ ok }) => ok,
      () => false,
    );
    if (isReady) return;
    await setTimeout(250);
  }
  throw new Error('The app has no WebDriver server: build it with pnpm app:build:e2e');
}
