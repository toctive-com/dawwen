// SPDX-License-Identifier: AGPL-3.0-only
// Records what the apps of a release upload, for the old-client test (02-architecture §3.4 rule 15, T0.7-23):
//
//   pnpm command-fixtures record --release v1.2.0 [--build web-12]
//
// Run it on a clean checkout of the release tag. It writes packages/sync/fixtures/old-clients/<release>.json, which the
// replay test runs against every later server. A set is never changed after it was recorded (docs/commands.md).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { recordOldClients } from '@dawwen/core/old-clients';

export const FIXTURE_DIR = 'packages/sync/fixtures/old-clients';

/** This checkout, whose Prettier formats the file. */
const REPOSITORY = resolve(import.meta.dirname, '../..');

const git = (root: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/** The text of the file, before Prettier gives it the layout of the repository. */
const renderSet = (set: unknown): string => `${JSON.stringify(set, null, 2)}\n`;

export function record(
  root: string,
  options: { release: string; build: string; force: boolean },
): string {
  if (git(root, 'status', '--porcelain') !== '' && !options.force) {
    throw new Error('The checkout has changes: record from a clean checkout of the tag');
  }
  const set = recordOldClients({
    release: options.release,
    commit: git(root, 'rev-parse', 'HEAD'),
    buildId: options.build,
  });
  const target = join(root, FIXTURE_DIR, `${options.release}.json`);
  if (existsSync(target) && !options.force) {
    throw new Error(`${relative(root, target)} exists: a recorded set is never changed`);
  }
  mkdirSync(join(root, FIXTURE_DIR), { recursive: true });
  writeFileSync(target, renderSet(set));
  execFileSync('pnpm', ['exec', 'prettier', '--write', '--log-level=warn', target], {
    cwd: REPOSITORY,
  });
  return target;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      release: { type: 'string' },
      build: { type: 'string', default: 'web-0' },
      force: { type: 'boolean', default: false },
    },
  });
  if (positionals[0] !== 'record' || values.release === undefined) {
    console.error(
      'Usage: pnpm command-fixtures record --release <tag or baseline> [--build web-N] [--force]',
    );
    process.exit(2);
  }
  const root = REPOSITORY;
  const target = record(root, {
    release: values.release,
    build: values.build,
    force: values.force,
  });
  console.log(`Wrote ${relative(root, target)}`);
}
