// SPDX-License-Identifier: AGPL-3.0-only
// Compares the commands of packages/core with the list of offline commands and the plan (02-architecture §3.4.1), and runs the
// examples of their older versions (rule 15).
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkInventory,
  checkOldUploads,
  COMMANDS,
  OFFLINE_INVENTORY,
  OLD_UPLOADS,
} from '@dawwen/core';

/** Reads the last cell, the milestone, of every task row. */
export function milestonesOf(markdown: string): Map<string, string> {
  const rows = markdown.matchAll(/^\|\s*(T\d+\.\d+-\d+)\s*\|.*\|\s*(M\d)\s*\|\s*$/gm);
  return new Map([...rows].map(([, task = '', milestone = '']) => [task, milestone]));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const plan = resolve(import.meta.dirname, '../../docs/plan');
  const files = [
    join(plan, '03-ai.md'),
    ...readdirSync(join(plan, 'features')).map((file) => join(plan, 'features', file)),
  ];
  const milestones = milestonesOf(files.map((file) => readFileSync(file, 'utf8')).join('\n'));
  const problems = [
    ...checkInventory(COMMANDS, OFFLINE_INVENTORY, (task) => milestones.get(task)),
    ...checkOldUploads(COMMANDS, OLD_UPLOADS),
  ];
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
