// SPDX-License-Identifier: AGPL-3.0-only
// The eval-trigger paths (06-quality §3, 03-ai §6.5) and their self-test, `evals-paths-selftest` (T0.7-16).
// A PR or hotfix that touches one of these paths runs the AI smoke eval; the deploy hotfix check (D-086) and the eval
// workflow use this list. The self-test fails when the list drifts from the files or from the plan:
// - a glob matches no file, so a rename would switch its gate off without anyone noticing;
// - a prompt, schema, context or defaults file sits where no glob reaches it;
// - the list here differs from the "One path list" of 06-quality §3.
import { readFileSync, readdirSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRepoFiles } from './check-spdx.ts';

export interface GatedPath {
  readonly glob: string;
  /** The plan task that puts the first file here. Until it is done, the glob may match nothing. */
  readonly filledBy?: string;
}

export const EVAL_PATHS: readonly GatedPath[] = [
  { glob: 'packages/ai/prompts/**', filledBy: 'T2.2-03' },
  { glob: 'packages/ai/src/schemas/**', filledBy: 'T2.3-92' },
  { glob: 'packages/pipeline/src/context/**', filledBy: 'T2.3-01' },
  { glob: 'packages/ai/src/registry/defaults.ts' },
];

/** Where a prompt, schema, context builder or model default would land if it moved. Each must be gated. */
export const LOOKALIKES: readonly string[] = [
  'packages/{ai,pipeline}/**/prompts/**',
  'packages/{ai,pipeline}/**/schemas/**',
  'packages/{ai,pipeline}/**/context/**',
  'packages/{ai,pipeline}/**/defaults.ts',
];

const DOC = 'docs/plan/06-quality.md';
const DOC_MARKER = '**One path list.**';

export function isGated(path: string, gated: readonly GatedPath[] = EVAL_PATHS): boolean {
  return gated.some(({ glob }) => matchesGlob(path, glob));
}

/** The globs of the "One path list" bullet of 06-quality §3: every code span that holds a path. */
export function documentedGlobs(markdown: string): string[] {
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => line.trimStart().startsWith(`- ${DOC_MARKER}`));
  if (start === -1) throw new Error(`${DOC}: no bullet starting with "${DOC_MARKER}"`);
  const end = lines.findIndex((line, index) => index > start && !/^\s{2,}\S/.test(line));
  const bullet = lines.slice(start, end === -1 ? undefined : end).join('\n');
  return [...bullet.matchAll(/`([^`\s]+\/[^`\s]*)`/g)].map(([, glob = '']) => glob);
}

export interface Repo {
  readonly files: readonly string[];
  readonly documented: readonly string[];
  /** Ids of every task row in the plan. */
  readonly tasks: ReadonlySet<string>;
  readonly done: ReadonlySet<string>;
}

/** Every way the list has drifted, as messages; empty when it matches. */
export function findDrift(repo: Repo, gated: readonly GatedPath[] = EVAL_PATHS): string[] {
  const problems: string[] = [];
  const listed = gated.map(({ glob }) => glob);
  for (const glob of repo.documented.filter((glob) => !listed.includes(glob))) {
    problems.push(`${glob}: in ${DOC} §3 but not in tools/scripts/eval-paths.ts`);
  }
  for (const glob of listed.filter((glob) => !repo.documented.includes(glob))) {
    problems.push(`${glob}: in tools/scripts/eval-paths.ts but not in ${DOC} §3`);
  }
  for (const { glob, filledBy } of gated) {
    if (filledBy !== undefined && !repo.tasks.has(filledBy)) {
      problems.push(`${glob}: ${filledBy} is not a task of the plan`);
    }
    if (repo.files.some((file) => matchesGlob(file, glob))) continue;
    if (filledBy === undefined || repo.done.has(filledBy)) {
      const after = filledBy === undefined ? '' : ` although ${filledBy} is done`;
      problems.push(
        `${glob}: matches no file${after}, so its eval gate never runs. Was it moved? Update the glob here and in ${DOC} §3`,
      );
    }
  }
  for (const file of repo.files) {
    if (LOOKALIKES.some((glob) => matchesGlob(file, glob)) && !isGated(file, gated)) {
      problems.push(
        `${file}: looks like a prompt, schema, context or model default, but no eval-trigger glob covers it. Move it, or add a glob here and in ${DOC} §3`,
      );
    }
  }
  return problems;
}

/** Task ids of the rows of every task table in the plan. */
export function taskIds(markdown: string): string[] {
  return [...markdown.matchAll(/^\| (T\d+\.\d+-\d+) \|/gm)].map(([, id = '']) => id);
}

export function readRepo(root: string): Repo {
  const plan = join(root, 'docs/plan');
  const planFiles = [
    ...readdirSync(join(plan, 'features')).map((name) => join(plan, 'features', name)),
    ...readdirSync(plan).map((name) => join(plan, name)),
  ].filter((path) => path.endsWith('.md'));
  const status = JSON.parse(readFileSync(join(plan, 'status.json'), 'utf8')) as {
    tasks: Record<string, { status: string }>;
  };
  return {
    files: listRepoFiles(root),
    documented: documentedGlobs(readFileSync(join(root, DOC), 'utf8')),
    tasks: new Set(planFiles.flatMap((path) => taskIds(readFileSync(path, 'utf8')))),
    done: new Set(
      Object.entries(status.tasks)
        .filter(([, task]) => task.status === 'done')
        .map(([id]) => id),
    ),
  };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = readRepo(resolve(import.meta.dirname, '../..'));
  for (const problem of findDrift(repo)) {
    console.error(problem);
    process.exitCode = 1;
  }
  for (const { glob, filledBy } of EVAL_PATHS) {
    if (filledBy !== undefined && !repo.files.some((file) => matchesGlob(file, glob))) {
      console.log(`${glob}: empty until ${filledBy} is done`);
    }
  }
}
