// SPDX-License-Identifier: AGPL-3.0-only
// Checks the metric alerts of infra/alerts/*.rules.yaml (T0.8-05, T0.8-20, F0.8 AC 10): their shape, a runbook section
// that exists for each, and cases that fire and stay silent for each (infra/alerts/tests/metrics.yaml). With
// --promtool it also turns the cases into promtool unit tests and runs them in the Prometheus image (needs Docker).
// The security rules (security.yaml) are replayed by apps/worker/src/alerts/replay.test.ts instead.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';
import { z } from 'zod';

const ROOT = resolve(import.meta.dirname, '../..');
const ALERTS = join(ROOT, 'infra/alerts');
/** Pinned like every image of the repository; the version Prometheus of T0.8-04 starts from. */
export const PROMETHEUS_IMAGE =
  'prom/prometheus:v3.5.0@sha256:63805ebb8d2b3920190daf1cb14a60871b16fd38bed42b857a3182bc621f4996';
/** Runbooks are read on GitHub, where the file and its headings are links. */
export const RUNBOOK_BASE = 'https://github.com/toctive-com/dawwen/blob/main/';

const ruleSchema = z.strictObject({
  alert: z.string().regex(/^[A-Z][A-Za-z0-9]+$/),
  expr: z.string().min(1),
  for: z
    .string()
    .regex(/^\d+[smhd]$/)
    .optional(),
  labels: z
    .object({
      severity: z.enum(['info', 'warning', 'critical']),
      area: z.enum(['app', 'host', 'postgres', 'backups', 'budgets']),
    })
    .catchall(z.string()),
  annotations: z.strictObject({
    summary: z.string().min(1),
    producer: z.string().min(1),
    runbook_url: z.string().startsWith(RUNBOOK_BASE),
  }),
});
export type Rule = z.infer<typeof ruleSchema> & { file: string };

const ruleFileSchema = z.strictObject({
  groups: z.array(z.strictObject({ name: z.string(), rules: z.array(ruleSchema).min(1) })).min(1),
});

const caseSchema = z.strictObject({
  alert: z.string(),
  fires: z.boolean(),
  title: z.string(),
  interval: z.string().default('1m'),
  series: z.record(z.string(), z.string()),
  at: z.string(),
  labels: z.record(z.string(), z.string()).default({}),
});
export type Case = z.infer<typeof caseSchema>;

export const RULE_FILES = (): string[] =>
  readdirSync(ALERTS)
    .filter((name) => name.endsWith('.rules.yaml'))
    .sort();

export function readRules(): Rule[] {
  return RULE_FILES().flatMap((file) =>
    ruleFileSchema
      .parse(parse(readFileSync(join(ALERTS, file), 'utf8')))
      .groups.flatMap(({ rules }) => rules.map((rule) => ({ ...rule, file }))),
  );
}

export function readCases(): Case[] {
  return z
    .strictObject({ cases: z.array(caseSchema) })
    .parse(parse(readFileSync(join(ALERTS, 'tests/metrics.yaml'), 'utf8'))).cases;
}

/** GitHub's anchor of a heading. */
export const slug = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/ /g, '-');

/** The anchors of a Markdown file. */
export function anchorsOf(markdown: string): string[] {
  return [...markdown.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading = '']) => slug(heading));
}

/** Problems with a runbook link: the file under docs/ops and the section must exist. */
export function checkRunbook(url: string): string | undefined {
  const [path = '', anchor] = url.slice(RUNBOOK_BASE.length).split('#');
  if (!/^docs\/ops\/[\w-]+\.md$/.test(path)) return `${url}: not a file of docs/ops`;
  const file = join(ROOT, path);
  if (!existsSync(file)) return `${url}: ${path} does not exist`;
  if (!anchor || !anchorsOf(readFileSync(file, 'utf8')).includes(anchor)) {
    return `${url}: ${path} has no section #${anchor ?? ''}`;
  }
  return undefined;
}

/** Everything wrong with the rule files and their cases. Empty when all is well. */
export function checkAlerts(rules = readRules(), cases = readCases()): string[] {
  const problems: string[] = [];
  const names = rules.map(({ alert }) => alert);
  for (const name of new Set(names.filter((name, index) => names.indexOf(name) !== index))) {
    problems.push(`${name}: defined twice`);
  }
  for (const rule of rules) {
    const runbook = checkRunbook(rule.annotations.runbook_url);
    if (runbook) problems.push(`${rule.alert}: ${runbook}`);
    for (const fires of [true, false]) {
      if (!cases.some((test) => test.alert === rule.alert && test.fires === fires)) {
        problems.push(
          `${rule.alert}: no case in tests/metrics.yaml where it ${fires ? 'fires' : 'stays silent'}`,
        );
      }
    }
  }
  for (const test of cases.filter(({ alert }) => !names.includes(alert))) {
    problems.push(`tests/metrics.yaml: "${test.title}" names no alert (${test.alert})`);
  }
  return problems;
}

/** The cases as a promtool test file. Rule files are read from `rulesDir`. */
export function promtoolTests(rules: Rule[], cases: Case[], rulesDir: string): object {
  const byName = new Map(rules.map((rule) => [rule.alert, rule]));
  return {
    rule_files: RULE_FILES().map((file) => `${rulesDir}/${file}`),
    evaluation_interval: '1m',
    tests: cases.map((test) => {
      const rule = byName.get(test.alert);
      if (!rule) throw new Error(`No alert ${test.alert}`);
      return {
        name: `${test.alert}: ${test.title}`,
        interval: test.interval,
        input_series: Object.entries(test.series).map(([series, values]) => ({ series, values })),
        alert_rule_test: [
          {
            eval_time: test.at,
            alertname: test.alert,
            exp_alerts: test.fires
              ? [
                  {
                    exp_labels: { ...rule.labels, ...test.labels },
                    exp_annotations: rule.annotations,
                  },
                ]
              : [],
          },
        ],
      };
    }),
  };
}

/** `promtool check rules` and `promtool test rules` in the Prometheus image. Throws when either fails. */
export function runPromtool(rules: Rule[], cases: Case[]): void {
  const work = mkdtempSync(join(tmpdir(), 'dawwen-alerts-'));
  try {
    writeFileSync(
      join(work, 'metrics.test.yaml'),
      stringify(promtoolTests(rules, cases, '/alerts')),
    );
    // The image runs as `nobody`; mkdtemp makes the folder private to us.
    chmodSync(work, 0o755);
    chmodSync(join(work, 'metrics.test.yaml'), 0o644);
    const docker = (...command: string[]) =>
      execFileSync(
        'docker',
        [
          'run',
          '--rm',
          '--network=none',
          '-v',
          `${ALERTS}:/alerts:ro`,
          '-v',
          `${work}:/tests:ro`,
          '--entrypoint',
          'promtool',
          PROMETHEUS_IMAGE,
          ...command,
        ],
        { stdio: 'inherit' },
      );
    docker('check', 'rules', ...RULE_FILES().map((file) => `/alerts/${file}`));
    docker('test', 'rules', '/tests/metrics.test.yaml');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rules = readRules();
  const cases = readCases();
  const problems = checkAlerts(rules, cases);
  for (const problem of problems) console.error(`infra/alerts: ${problem}`);
  if (problems.length > 0) process.exit(1);
  if (process.argv.includes('--promtool')) {
    try {
      runPromtool(rules, cases);
    } catch {
      // promtool has printed what failed.
      process.exit(1);
    }
  }
}
