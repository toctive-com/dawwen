// SPDX-License-Identifier: AGPL-3.0-only
// Fails when a workflow or a composite action could write a secret to the log (02-architecture §8.4, 06-quality §6.1,
// T0.6-08). GitHub masks the values it knows, but not a value that a script changed, split or encoded, so a secret
// reaches a script only through `env:`, and the script never prints it or traces itself while it holds one.
//
//   pnpm check:workflows
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

export interface Problem {
  file: string;
  /** `job/step` or `step` of an action. */
  where: string;
  message: string;
}

/** An expression that gives a secret: `secrets.X`, `secrets['X']`, the token of the run. */
const SECRET_EXPRESSION = /\$\{\{[^}]*\b(secrets\b|github\.token\b)[^}]*\}\}/;
/**
 * In a composite action, also every input: a caller passes its secrets as inputs, and the action cannot tell which. So an
 * input reaches a script only through `env:`, and a variable set from an input counts as holding a secret.
 */
const ACTION_SECRET_EXPRESSION = /\$\{\{[^}]*\b(secrets\b|github\.token\b|inputs\b)[^}]*\}\}/;
/** Every secret at once, which no masking can follow. */
const ALL_SECRETS = /toJSON\(\s*secrets\s*\)/;
/** `set -x`, `set -ex`, `set -o xtrace`, `bash -x`: the shell prints each command with its values. */
const TRACING =
  /(^|[\s;&|(])(set\s+-[a-wyz]*x[a-z]*\b|set\s+-o\s+xtrace\b|(ba|z)?sh\s+(-[a-z]*\s+)*-[a-z]*x[a-z]*\b)/m;
/** Commands that print every variable. */
const DUMPS =
  /(^|[\s;&|(])(printenv|env|export\s+-p|declare\s+-[a-z]*[px][a-z]*|set)\s*($|[;&|)>])/m;
/** Hides a value in the log: the one thing a script may do with a secret besides passing it on. */
const MASK = /::add-mask::/;

type Env = Record<string, unknown>;

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  shell?: string;
  env?: Env;
  with?: Env;
}

interface Job {
  env?: Env;
  steps?: Step[];
  defaults?: { run?: { shell?: string } };
  uses?: string;
}

/** The variables of `env` whose value comes from a secret. */
const secretNames = (env: Env | undefined, secret = SECRET_EXPRESSION): string[] =>
  Object.entries(env ?? {})
    .filter(([, value]) => typeof value === 'string' && secret.test(value))
    .map(([name]) => name);

/** A line that writes `$NAME` or `${NAME}` to the log or to a file of the run. */
function printsVariable(script: string, name: string): boolean {
  const reference = new RegExp(`\\$(\\{${name}\\b|${name}\\b)`);
  return script.split('\n').some((line) => {
    if (MASK.test(line) || !reference.test(line)) return false;
    return (
      /(^|[\s;&|(])((echo|printf|tee)\b|cat\s+<<<)/.test(line) ||
      /\bGITHUB_(OUTPUT|ENV|STEP_SUMMARY)\b/.test(line)
    );
  });
}

function checkSteps(
  steps: readonly Step[],
  inherited: { secrets: string[]; shell?: string },
  report: (where: string, message: string) => void,
  prefix: string,
  secret = SECRET_EXPRESSION,
): void {
  steps.forEach((step, index) => {
    const where = `${prefix}${step.name ?? step.id ?? `step ${index + 1}`}`;
    const secrets = [...inherited.secrets, ...secretNames(step.env, secret)];
    if (step.run === undefined) return;
    const script = step.run;
    if (secret.test(script)) {
      report(
        where,
        secret === SECRET_EXPRESSION
          ? 'uses a secret inside `run:`; pass it through `env:` and refer to the variable'
          : 'uses an input or a secret inside `run:`; pass it through `env:` and refer to the variable',
      );
    }
    if (secrets.length === 0) return;
    const shell = step.shell ?? inherited.shell ?? '';
    if (TRACING.test(script) || /\s-[a-z]*x/.test(shell)) {
      report(where, `traces its commands while it holds ${secrets.join(', ')}`);
    }
    if (DUMPS.test(script))
      report(where, `prints every variable while it holds ${secrets.join(', ')}`);
    for (const name of secrets) {
      if (printsVariable(script, name)) report(where, `prints ${name}, which holds a secret`);
    }
  });
}

/** The problems of one workflow or composite action, given as YAML text. */
export function checkWorkflow(text: string, file: string): Problem[] {
  const problems: Problem[] = [];
  const report = (where: string, message: string) => problems.push({ file, where, message });
  if (ALL_SECRETS.test(text)) report('file', 'passes every secret at once with toJSON(secrets)');
  const document = (parse(text) ?? {}) as {
    env?: Env;
    jobs?: Record<string, Job>;
    runs?: { using?: string; steps?: Step[] };
    defaults?: { run?: { shell?: string } };
  };
  const workflowSecrets = secretNames(document.env);
  for (const [id, job] of Object.entries(document.jobs ?? {})) {
    const shell = job.defaults?.run?.shell ?? document.defaults?.run?.shell;
    checkSteps(
      job.steps ?? [],
      { secrets: [...workflowSecrets, ...secretNames(job.env)], ...(shell && { shell }) },
      report,
      `${id}/`,
    );
  }
  // A composite action gets its secrets as inputs (ACTION_SECRET_EXPRESSION).
  if (document.runs?.using === 'composite') {
    checkSteps(document.runs.steps ?? [], { secrets: [] }, report, '', ACTION_SECRET_EXPRESSION);
  }
  return problems;
}

/** The workflows and the composite actions of the repository. */
export function workflowFiles(root: string): string[] {
  const workflows = join(root, '.github/workflows');
  const actions = join(root, '.github/actions');
  return [
    ...(existsSync(workflows) ? readdirSync(workflows) : [])
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => join(workflows, name)),
    ...(existsSync(actions) ? readdirSync(actions) : [])
      .flatMap((name) => ['action.yml', 'action.yaml'].map((file) => join(actions, name, file)))
      .filter((path) => existsSync(path)),
  ];
}

function main(): void {
  const root = resolve(import.meta.dirname, '../..');
  const problems = workflowFiles(root).flatMap((path) =>
    checkWorkflow(readFileSync(path, 'utf8'), relative(root, path)),
  );
  for (const { file, where, message } of problems) console.error(`${file} (${where}): ${message}`);
  if (problems.length > 0) process.exitCode = 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
