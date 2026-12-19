// SPDX-License-Identifier: AGPL-3.0-only
// Fails when a source file does not declare the repository licence near its top.
// Checks the paths given as arguments (the staged files in the pre-commit hook), or the whole repo.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LICENSE_ID = 'AGPL-3.0-only';
const HEADER_LINES = 5;

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.sql',
  '.rs',
  '.swift',
  '.kt',
  '.kts',
  '.py',
]);

// The whole comment must be the tag, so "AGPL-3.0-only OR MIT" and string literals do not pass.
const HEADER =
  /^\s*(?:\/\/|\/\*+|\*|--|#)\s*SPDX-License-Identifier: AGPL-3\.0-only\s*(?:\*\/)?\s*$/;

/** Written by drizzle-kit, and never edited afterwards. */
const GENERATED = /^packages\/db\/migrations\//;

export function isSourceFile(path: string): boolean {
  return !GENERATED.test(path) && SOURCE_EXTENSIONS.has(extname(path).toLowerCase());
}

export function hasSpdxHeader(content: string): boolean {
  return content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/, HEADER_LINES)
    .some((line) => HEADER.test(line));
}

/** Tracked and new files, without ignored ones or files deleted from the working tree. */
export function listRepoFiles(root: string): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return [...new Set(output.split('\0'))].filter(
    (path) => path !== '' && existsSync(join(root, path)),
  );
}

export function findMissingHeaders(
  root: string,
  paths: string[] = listRepoFiles(root),
): { checked: number; missing: string[] } {
  const sources = paths.filter(isSourceFile);
  const missing = sources.filter((path) => !hasSpdxHeader(readFileSync(join(root, path), 'utf8')));
  return { checked: sources.length, missing };
}

function main(): void {
  const root = resolve(import.meta.dirname, '../..');
  const paths = process.argv.slice(2);
  const { checked, missing } = findMissingHeaders(root, paths.length > 0 ? paths : undefined);
  if (missing.length > 0) {
    console.error(
      `Missing "SPDX-License-Identifier: ${LICENSE_ID}" in the first ${HEADER_LINES} lines:`,
    );
    for (const path of missing) console.error(`  ${path}`);
    process.exitCode = 1;
    return;
  }
  console.log(`SPDX headers: ${checked} source files checked.`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
