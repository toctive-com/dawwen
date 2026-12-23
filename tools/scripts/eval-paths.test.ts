// SPDX-License-Identifier: AGPL-3.0-only
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  EVAL_PATHS,
  documentedGlobs,
  findDrift,
  isGated,
  readRepo,
  taskIds,
  type GatedPath,
  type Repo,
} from './eval-paths.ts';

const gated: GatedPath[] = [
  { glob: 'packages/ai/prompts/**', filledBy: 'T2.2-03' },
  { glob: 'packages/ai/src/registry/defaults.ts' },
];

function repo(change: Partial<Repo> = {}): Repo {
  return {
    files: ['packages/ai/prompts/extract.items/v1.md', 'packages/ai/src/registry/defaults.ts'],
    documented: ['packages/ai/prompts/**', 'packages/ai/src/registry/defaults.ts'],
    tasks: new Set(['T2.2-03']),
    done: new Set(),
    ...change,
  };
}

describe('findDrift', () => {
  test('accepts a list that matches the files and the plan', () => {
    expect(findDrift(repo(), gated)).toEqual([]);
  });

  test('fails when a glob matches no file because the folder was renamed', () => {
    const files = ['packages/ai/src/models/defaults.ts', 'packages/ai/prompts/a/v1.md'];
    expect(findDrift(repo({ files }), gated)).toEqual([
      expect.stringMatching(/^packages\/ai\/src\/registry\/defaults\.ts: matches no file/),
      expect.stringMatching(/^packages\/ai\/src\/models\/defaults\.ts: looks like/),
    ]);
  });

  test('lets a glob stay empty only while the task that fills it is open', () => {
    const files = ['packages/ai/src/registry/defaults.ts'];
    expect(findDrift(repo({ files }), gated)).toEqual([]);
    expect(findDrift(repo({ files, done: new Set(['T2.2-03']) }), gated)).toEqual([
      expect.stringMatching(
        /^packages\/ai\/prompts\/\*\*: matches no file although T2\.2-03 is done/,
      ),
    ]);
  });

  test('fails when the task that fills a glob is not in the plan', () => {
    expect(findDrift(repo({ tasks: new Set() }), gated)).toEqual([
      'packages/ai/prompts/**: T2.2-03 is not a task of the plan',
    ]);
  });

  test.each([
    'packages/ai/src/prompts/extract.items/v2.md',
    'packages/ai/src/schemas/extract.ts',
    'packages/pipeline/src/context/pack.ts',
    'packages/pipeline/src/stages/defaults.ts',
  ])('fails when %s lies outside every glob', (file) => {
    const files = [...repo().files, file];
    expect(findDrift(repo({ files }), gated)).toEqual([
      expect.stringMatching(new RegExp(`^${file.replaceAll('.', '\\.')}: looks like`)),
    ]);
  });

  test('fails when the plan lists a glob the script lacks', () => {
    const documented = [...repo().documented, 'packages/ai/src/schemas/**'];
    expect(findDrift(repo({ documented }), gated)).toEqual([
      'packages/ai/src/schemas/**: in docs/plan/06-quality.md §3 but not in tools/scripts/eval-paths.ts',
    ]);
  });

  test('fails when the script lists a glob the plan lacks', () => {
    const documented = ['packages/ai/prompts/**'];
    expect(findDrift(repo({ documented }), gated)).toEqual([
      'packages/ai/src/registry/defaults.ts: in tools/scripts/eval-paths.ts but not in docs/plan/06-quality.md §3',
    ]);
  });
});

describe('documentedGlobs', () => {
  const markdown = [
    '- **Single source.** Not this one: `packages/core/**/time/**`.',
    '- **One path list.** The globs are `packages/ai/prompts/**` and',
    '  `packages/ai/src/registry/defaults.ts`, run by `pnpm check` (`ci.yml`).',
    '- **Next.** Not this one either: `packages/x/**`.',
  ].join('\n');

  test('reads the paths of the "One path list" bullet only', () => {
    expect(documentedGlobs(markdown)).toEqual([
      'packages/ai/prompts/**',
      'packages/ai/src/registry/defaults.ts',
    ]);
  });

  test('fails when the bullet is gone', () => {
    expect(() => documentedGlobs('- **Other.** `a/b`')).toThrow(/One path list/);
  });
});

test('taskIds reads the ids of task rows', () => {
  const markdown = '| T0.7-16 | `evals-paths-selftest` | S |\n| T12.3-04 | x |\nSee T9.9-99.';
  expect(taskIds(markdown)).toEqual(['T0.7-16', 'T12.3-04']);
});

test('isGated', () => {
  expect(isGated('packages/ai/prompts/extract.items/v4.md')).toBe(true);
  expect(isGated('packages/ai/src/registry/defaults.ts')).toBe(true);
  expect(isGated('packages/ai/src/registry/defaults.test.ts')).toBe(false);
  expect(isGated('packages/core/src/time/resolve.ts')).toBe(false);
});

test('evals-paths-selftest: the repository matches its eval-trigger globs', () => {
  const actual = readRepo(resolve(import.meta.dirname, '../..'));
  expect(findDrift(actual)).toEqual([]);
  expect(actual.documented.toSorted()).toEqual(EVAL_PATHS.map(({ glob }) => glob).toSorted());
});
