// SPDX-License-Identifier: AGPL-3.0-only
// Runs the Tauri command with the CSP for the servers of this build: `node scripts/tauri.ts build`.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { type Csp, desktopCsp } from './csp.ts';

const desktop = resolve(import.meta.dirname, '..');
const web = JSON.parse(readFileSync(resolve(desktop, '../../infra/web/csp.json'), 'utf8')) as Csp;
/** Like in apps/mobile/src/env.ts, which checks it when the web app is built. */
const apiUrl = process.env['EXPO_PUBLIC_API_URL'] || 'http://localhost:8080';
const config = JSON.stringify({ app: { security: { csp: desktopCsp(web, apiUrl) } } });

const [command = 'build', ...rest] = process.argv.slice(2);
const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
const { status } = spawnSync(process.execPath, [cli, command, '--config', config, ...rest], {
  cwd: desktop,
  stdio: 'inherit',
});
process.exitCode = status ?? 1;
