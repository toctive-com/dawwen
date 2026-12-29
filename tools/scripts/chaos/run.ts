// SPDX-License-Identifier: AGPL-3.0-only
// The chaos/durability suite (T0.6-14, 06-quality §2.1 and §2.7, docs/qa/chaos.md): starts the ephemeral stack of
// compose.chaos.yml on this computer, runs each scenario against it, brings the stack back after each, writes the
// report and removes the stack. Nightly in nightly.yml, and in the week of each milestone exit from M1 (06 §10.3).
//
//   pnpm chaos                       every scenario
//   pnpm chaos worker-crash          some of them
//   pnpm chaos --list                what there is
//
// CHAOS_BUILD=0 uses images that are already built; CHAOS_KEEP=1 leaves the stack running afterwards.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareBuckets } from './objects.ts';
import { prepareMarks } from './probes.ts';
import { exitCode, runScenarios, type Scenario, summary } from './scenario.ts';
import { archiveOutage } from './scenarios/archive-outage.ts';
import { duplicateWebhook } from './scenarios/duplicate-webhook.ts';
import { networkFlapping } from './scenarios/network-flapping.ts';
import { objectStoreOutage } from './scenarios/objectstore-outage.ts';
import { postgresRestart } from './scenarios/postgres-restart.ts';
import { workerCrash } from './scenarios/worker-crash.ts';
import { assertEphemeral, contextEndpoint, localDocker, Stack } from './stack.ts';

/** In the order they run: the archive scenario last, it takes longest. */
export const SCENARIOS: readonly Scenario[] = [
  postgresRestart,
  workerCrash,
  objectStoreOutage,
  networkFlapping,
  duplicateWebhook,
  archiveOutage,
];

/** The services a scenario may take off the network; healing puts them back. */
const CUT_OFF = ['postgres', 'objectstore'] as const;

/** Picks scenarios by name; an unknown name is an error, not an empty run. */
export function select(scenarios: readonly Scenario[], names: readonly string[]): Scenario[] {
  if (names.length === 0) return [...scenarios];
  const unknown = names.filter((name) => !scenarios.some((scenario) => scenario.name === name));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown scenario ${unknown.join(', ')}; there are ${scenarios.map(({ name }) => name).join(', ')}`,
    );
  }
  return scenarios.filter(({ name }) => names.includes(name));
}

/** Everything running and connected again, the buckets and keys as they were. */
export function heal(stack: Stack): void {
  for (const service of CUT_OFF) stack.connect(service);
  stack.up(false);
  prepareBuckets(stack);
}

/** Ignored by git, like every `build/` two levels down. */
export const REPORT_DIR = resolve(import.meta.dirname, '../build/chaos');

async function main(args: readonly string[]): Promise<number> {
  if (args.includes('--list')) {
    for (const { name, title, pending } of SCENARIOS) {
      console.log(`${name.padEnd(20)} ${title}${pending ? ` (pending: ${pending})` : ''}`);
    }
    return 0;
  }
  const scenarios = select(SCENARIOS, args);
  assertEphemeral(process.env, contextEndpoint(localDocker));
  const stack = new Stack(localDocker);
  const log = (message: string) =>
    console.log(`[chaos ${new Date().toISOString().slice(11, 19)}] ${message}`);
  try {
    log('starting the stack');
    stack.up(process.env.CHAOS_BUILD !== '0');
    prepareBuckets(stack);
    prepareMarks(stack);
    const outcomes = await runScenarios(scenarios, { stack, heal, log });
    mkdirSync(REPORT_DIR, { recursive: true });
    const report = summary(outcomes);
    writeFileSync(resolve(REPORT_DIR, 'report.json'), `${JSON.stringify(outcomes, null, 2)}\n`);
    writeFileSync(resolve(REPORT_DIR, 'report.md'), report);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
    console.log(`\n${report}`);
    return exitCode(outcomes);
  } catch (error) {
    // The stack's last words, before it is removed.
    log(`the run broke off: ${error instanceof Error ? error.message : String(error)}`);
    mkdirSync(REPORT_DIR, { recursive: true });
    writeFileSync(
      resolve(REPORT_DIR, 'stack.log'),
      stack.tryCompose(['logs', '--no-color']).stdout,
    );
    return 1;
  } finally {
    if (process.env.CHAOS_KEEP === '1')
      log('the stack keeps running (CHAOS_KEEP=1): pnpm chaos:compose down --volumes');
    else stack.tryCompose(['down', '--volumes', '--remove-orphans']);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
