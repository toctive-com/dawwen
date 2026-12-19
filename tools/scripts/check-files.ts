// SPDX-License-Identifier: AGPL-3.0-only
// Fails when the repository contains build output, a private .env file or a very large file.
// Checks the paths given as arguments (the staged files in the pre-commit hook), or the whole repo.
import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRepoFiles } from './check-spdx.ts';

const MAX_BYTES = 1024 * 1024;
const GENERATED =
  /(?:^|\/)(?:node_modules|\.turbo|\.expo)\/|^[^/]+\/[^/]+\/(?:dist|coverage)\/|\/src-tauri\/(?:target|gen\/schemas)\//;
const PRIVATE_ENV = /(?:^|\/)\.env(?:\.(?!example$)[^/]*)?$/;

export function problemWith(path: string, bytes: number): string | undefined {
  if (GENERATED.test(path)) return 'build output: add it to .gitignore';
  if (PRIVATE_ENV.test(path)) return 'private settings: only .env.example may be committed';
  if (bytes > MAX_BYTES) return `${(bytes / MAX_BYTES).toFixed(1)} MB: the limit is 1 MB`;
  return undefined;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, '../..');
  const paths = process.argv.slice(2);
  for (const path of paths.length > 0 ? paths : listRepoFiles(root)) {
    const problem = problemWith(path, statSync(join(root, path)).size);
    if (problem) {
      console.error(`${path}: ${problem}`);
      process.exitCode = 1;
    }
  }
}
