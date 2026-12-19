// SPDX-License-Identifier: AGPL-3.0-only
// Runs after `pnpm install`. Plain JavaScript without imports from node_modules, so that installs
// without a git checkout or without dev dependencies (container builds) skip it instead of failing.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const hasLefthook = existsSync(join(root, 'node_modules/lefthook'));

if (existsSync(join(root, '.git')) && hasLefthook && !process.env['CI']) {
  const { status } = spawnSync('pnpm', ['exec', 'lefthook', 'install'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  process.exitCode = status ?? 1;
}
