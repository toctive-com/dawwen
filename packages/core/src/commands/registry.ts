// SPDX-License-Identifier: AGPL-3.0-only
import { setFlag } from '../settings/flags.js';
import { updateSettings } from '../settings/update.js';
import type { AnyCommand, Touches } from './define.js';
import { CommandError } from './errors.js';
import type { OfflineCommand } from './offline-inventory.js';

/** Every command of the product. */
export const COMMANDS: readonly AnyCommand[] = [updateSettings, setFlag];

/**
 * Finds the command of an upload, or says why a device may not run it. `serverOwned` has the columns that devices
 * never set (§2.13). Old apps and changed apps can send anything.
 */
export function resolveUpload(
  upload: { name: string; v: number; args: unknown },
  serverOwned: Touches,
  commands: readonly AnyCommand[] = COMMANDS,
): AnyCommand {
  const command = commands.find(({ name }) => name === upload.name);
  // Older versions are upgraded first (T0.5-25).
  if (!command || command.v !== upload.v) throw new CommandError('E_UNKNOWN_COMMAND');
  if (!command.clientCallable) throw new CommandError('E_NOT_CLIENT_CALLABLE');
  const forbidden = Object.keys(command.touches as Touches).flatMap((table) =>
    Object.hasOwn(serverOwned, table) ? (serverOwned[table] ?? []) : [],
  );
  const found = keysOf(upload.args).filter((key) => forbidden.includes(key));
  if (found.length > 0) throw new CommandError('E_SERVER_OWNED', [...new Set(found)]);
  return command;
}

/** The fields of the arguments and of their `patch`. Deeper ones are content, not columns. */
function keysOf(args: unknown): string[] {
  if (typeof args !== 'object' || args === null) return [];
  const { patch } = args as { patch?: unknown };
  return [args, typeof patch === 'object' && patch !== null ? patch : {}].flatMap(Object.keys);
}

/** The problems between the commands, the offline list and the plan. `milestoneOf` reads the plan. */
export function checkInventory(
  commands: readonly AnyCommand[],
  inventory: readonly OfflineCommand[],
  milestoneOf: (task: string) => string | undefined,
): string[] {
  const problems: string[] = [];
  const names = commands.map(({ name }) => name);
  for (const name of new Set(names.filter((name, index) => names.indexOf(name) !== index))) {
    problems.push(`${name}: two commands have this name`);
  }
  for (const { name, v, clientCallable } of commands) {
    const entries = inventory.filter((entry) => entry.name === name);
    if (clientCallable && entries.length !== 1) {
      problems.push(`${name}: is clientCallable, but is ${entries.length} times in the inventory`);
    }
    if (!clientCallable && entries.length > 0) {
      problems.push(`${name}: is in the inventory, but is not clientCallable`);
    }
    if (entries[0] && entries[0].v !== v) {
      problems.push(`${name}: is version ${v}, but the inventory has ${entries[0].v}`);
    }
  }
  for (const { name, milestone, task } of inventory) {
    if (!names.includes(name)) problems.push(`${name}: is in the inventory, but does not exist`);
    const planned = milestoneOf(task);
    if (planned !== milestone) {
      problems.push(`${name}: is for ${milestone}, but ${task} is ${planned ?? 'not in the plan'}`);
    }
  }
  return problems;
}
