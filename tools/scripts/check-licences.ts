// SPDX-License-Identifier: AGPL-3.0-only
// Fails when an npm dependency has a licence that may not be combined with AGPL-3.0.
// Rust dependencies are covered by apps/desktop/src-tauri/deny.toml.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Permissive licences, and copyleft ones that are compatible with AGPL-3.0. */
const ALLOWED = new Set([
  '0BSD',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'ISC',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'MIT',
  'MIT-0',
  'MPL-2.0',
  'OFL-1.1',
  'PSF-2.0',
  'Python-2.0',
  'Unlicense',
  'Zlib',
]);

/** A person read the licence of exactly these versions, because their package.json does not name it. */
const READ_BY_HAND = new Map([
  ['css-value@0.0.1', 'MIT'], // in its Readme.md
  ['ts-codec@1.3.0', 'MIT'], // LICENCE in github.com/julienvincent/ts-codec; only for tests
]);

/**
 * Evaluates an SPDX expression: one side of OR must be allowed, and both sides of AND. Exceptions
 * (WITH) and anything that is not valid SPDX are refused, so that a person looks at them.
 */
export function isAllowed(expression: string): boolean {
  const tokens = expression.match(/[()]|[^\s()]+/g) ?? [];
  let position = 0;
  let valid = tokens.length > 0;

  const term = (): boolean => {
    const token = tokens[position];
    position += 1;
    if (token !== '(') return token !== undefined && ALLOWED.has(token);
    const inner = any();
    if (tokens[position] !== ')') valid = false;
    position += 1;
    return inner;
  };
  const all = (): boolean => {
    let result = term();
    while (tokens[position] === 'AND') {
      position += 1;
      result = term() && result;
    }
    return result;
  };
  const any = (): boolean => {
    let result = all();
    while (tokens[position] === 'OR') {
      position += 1;
      result = all() || result;
    }
    return result;
  };

  const result = any();
  return valid && position === tokens.length && result;
}

type Report = Record<string, { name: string; versions: string[] }[]>;

export function findRefused(report: Report): string[] {
  return Object.entries(report)
    .filter(([licence]) => !isAllowed(licence))
    .flatMap(([licence, packages]) =>
      packages
        .map(({ name, versions }) => ({
          name,
          versions: versions.filter(
            (version) => !isAllowed(READ_BY_HAND.get(`${name}@${version}`) ?? licence),
          ),
        }))
        .filter(({ versions }) => versions.length > 0)
        .map(({ name, versions }) => `${name}@${versions.join(', ')}: ${licence}`),
    );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = execFileSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    cwd: resolve(import.meta.dirname, '../..'),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  const report = JSON.parse(output) as Report;
  const total = Object.values(report).flat().length;
  // An empty list would mean the report changed shape, not that there is nothing to check.
  if (total < 100) throw new Error(`Only ${total} dependencies found: the report looks wrong`);
  const refused = findRefused(report);
  if (refused.length > 0) {
    console.error('Licences that are not on the allow-list in tools/scripts/check-licences.ts:');
    for (const line of refused) console.error(`  ${line}`);
    process.exitCode = 1;
  } else {
    console.log(`Licences: ${total} dependencies checked.`);
  }
}
