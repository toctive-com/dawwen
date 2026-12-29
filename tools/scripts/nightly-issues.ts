// SPDX-License-Identifier: AGPL-3.0-only
// The last job of nightly.yml: one open issue per failing area, and one per flaky test (06-quality §6.1, §2.6). An area
// that fails again gets a comment on its open issue instead of a second issue. Uses the GitHub CLI with the token of
// the run, which may only write issues.
//
//   NEEDS='{"web-e2e":{"result":"failure"}}' RUN_URL=… pnpm nightly-issues [flaky.json] [--dry-run]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { entryFor, type Flaky, QUARANTINE_DAYS, QUARANTINE_FILE } from './quarantine.ts';

/** What each job of nightly.yml covers, for the title of its issue. */
export const AREAS: Readonly<Record<string, string>> = {
  'web-e2e': 'browser tests',
  desktop: 'desktop app on three systems',
  'pseudo-locales': 'pseudo-locale screenshots',
  audit: 'dependency audit',
  'old-clients': 'commands of released apps',
  chaos: 'chaos scripts on the ephemeral stack',
  quarantine: 'quarantine of flaky tests',
};

export const LABELS = {
  nightly: { color: 'b60205', description: 'A part of nightly.yml fails' },
  flaky: { color: 'fbca04', description: 'A test that fails now and then (06-quality §2.6)' },
} as const;

type Label = keyof typeof LABELS;

export interface Issue {
  number: number;
  title: string;
}

export type Action =
  | {
      kind: 'create';
      title: string;
      body: string;
      label: Label;
      /** A flaky test: once the issue has its number, a comment gives the entry of quarantine.json. */
      quarantine?: { test: string; today: string };
    }
  | { kind: 'comment'; number: number; body: string };

const needsSchema = z.record(z.string(), z.object({ result: z.string() }));

export const areaTitle = (job: string) => `Nightly: ${AREAS[job] ?? job} (${job}) fails`;
export const flakyTitle = (test: string) => `Flaky test: ${test}`;

/**
 * What to write, from the results of the jobs (`toJSON(needs)`), the flaky tests and the open issues with either label.
 * A cancelled job counts as failed: a job that ran out of time is not a passing one.
 */
export function plan(input: {
  needs: unknown;
  flaky: readonly Flaky[];
  open: readonly Issue[];
  runUrl: string;
  today: string;
}): Action[] {
  const { flaky, open, runUrl, today } = input;
  const existing = (title: string) => open.find((issue) => issue.title === title);
  const actions: Action[] = [];
  for (const [job, { result }] of Object.entries(needsSchema.parse(input.needs))) {
    if (result !== 'failure' && result !== 'cancelled') continue;
    const title = areaTitle(job);
    const issue = existing(title);
    actions.push(
      issue
        ? { kind: 'comment', number: issue.number, body: `Failed again (${result}): ${runUrl}` }
        : {
            kind: 'create',
            title,
            label: 'nightly',
            body: [
              `The job \`${job}\` of nightly.yml ended with \`${result}\` in ${runUrl}.`,
              '',
              'Later failures are added here as comments. Close this issue when the job passes again.',
            ].join('\n'),
          },
    );
  }
  for (const { test, projects } of flaky) {
    const title = flakyTitle(test);
    const issue = existing(title);
    const where = projects.map((project) => `\`${project}\``).join(', ');
    actions.push(
      issue
        ? { kind: 'comment', number: issue.number, body: `Flaky again in ${where}: ${runUrl}` }
        : {
            kind: 'create',
            title,
            label: 'flaky',
            body: [
              `Failed and then passed on the retry in ${where}: ${runUrl}`,
              '',
              `Quarantine it while it is fixed (06-quality §2.6) with the entry of the next comment. Close this issue with the fix.`,
            ].join('\n'),
            quarantine: { test, today },
          },
    );
  }
  return actions;
}

type Gh = (args: string[]) => string;

const gh: Gh = (args) => execFileSync('gh', args, { encoding: 'utf8' });

/** The comment that proposes the quarantine of a flaky test, with the number of its issue. */
export const proposal = (test: string, issue: number, today: string) =>
  [
    `To quarantine it, add this entry to the list \`tests\` of \`${QUARANTINE_FILE}\`:`,
    '',
    '```json',
    JSON.stringify(entryFor(test, issue, today)),
    '```',
    '',
    `The blocking jobs then skip it and a job that does not block runs it. Fix or delete it within ${String(QUARANTINE_DAYS)} days;`,
    'after that date nightly.yml reports the entry.',
  ].join('\n');

/** Carries out the plan with the GitHub CLI. Creates the labels it needs first. */
export function run(actions: readonly Action[], cli: Gh = gh): void {
  const labels = new Set(
    actions.flatMap((action) => (action.kind === 'create' ? [action.label] : [])),
  );
  for (const label of labels) {
    const { color, description } = LABELS[label];
    cli(['label', 'create', label, '--color', color, '--description', description, '--force']);
  }
  for (const action of actions) {
    if (action.kind === 'create') {
      const url = cli([
        'issue',
        'create',
        '--title',
        action.title,
        '--label',
        action.label,
        '--body',
        action.body,
      ]);
      const number = Number(/\/issues\/(\d+)\s*$/.exec(url)?.[1]);
      if (action.quarantine && Number.isInteger(number)) {
        const { test, today } = action.quarantine;
        cli(['issue', 'comment', String(number), '--body', proposal(test, number, today)]);
      }
    } else {
      cli(['issue', 'comment', String(action.number), '--body', action.body]);
    }
  }
}

export function openIssues(cli: Gh = gh): Issue[] {
  return Object.keys(LABELS).flatMap((label) =>
    z
      .array(z.object({ number: z.int(), title: z.string() }))
      .parse(
        JSON.parse(
          cli([
            'issue',
            'list',
            '--state',
            'open',
            '--label',
            label,
            '--limit',
            '500',
            '--json',
            'number,title',
          ]),
        ),
      ),
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  const [file] = process.argv.slice(2).filter((argument) => argument !== '--dry-run');
  // A missing file: the job that writes it did not run.
  const flaky = file && existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Flaky[]) : [];
  const actions = plan({
    needs: JSON.parse(process.env['NEEDS'] ?? '{}'),
    flaky,
    open: openIssues(),
    runUrl: process.env['RUN_URL'] ?? '',
    today: new Date().toISOString().slice(0, 10),
  });
  if (dryRun) {
    // A run outside `main` (a test of the workflow) says what it would write, and writes nothing.
    for (const action of actions) console.log(JSON.stringify(action));
  } else {
    run(actions);
  }
  console.log(`${String(actions.length)} issues to open or update${dryRun ? ' (dry run)' : ''}`);
}
