// SPDX-License-Identifier: AGPL-3.0-only
// Starts the stack of infra/compose/compose.e2e.yml before the tests and removes it after them, data included.
//   E2E_BUILD=0  use the images that are there (CI loads them from the job that built them)
//   E2E_KEEP=1   leave the stack running, to look at it or to run again sooner
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../../..');

const compose = (...args: string[]) =>
  execFileSync('pnpm', ['--silent', 'e2e:compose', ...args], { cwd: root, stdio: 'inherit' });

export default function globalSetup(): () => void {
  const build = process.env['E2E_BUILD'] !== '0';
  compose('up', '--detach', '--wait', build ? '--build' : '--no-build');
  return () => {
    if (process.env['E2E_KEEP'] !== '1') compose('down', '--volumes');
  };
}
