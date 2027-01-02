// SPDX-License-Identifier: AGPL-3.0-only
import { ALIAS_COMMANDS } from '../alias-commands.js';
import { BRIEF_COMMANDS } from '../briefs/commands.js';
import { CAPTURE_COMMANDS } from '../capture/commands.js';
import { FOCUS_COMMANDS } from '../focus/commands.js';
import { ITEM_COMMANDS } from '../items/commands.js';
import { ITEM_CREATE_COMMANDS } from '../items/create.js';
import { POSTPONE_COMMANDS } from '../items/postpone.js';
import { RECURRENCE_COMMANDS } from '../items/recurrence.js';
import { SPLIT_MERGE_COMMANDS } from '../items/split-merge.js';
import { SUBTASK_COMMANDS } from '../items/subtasks.js';
import { MEMORY_COMMANDS } from '../memory/commands.js';
import { NOTIFICATION_COMMANDS } from '../notifications/commands.js';
import { PERSON_COMMANDS } from '../people/commands.js';
import { PERSON_MERGE_COMMANDS } from '../people/merge.js';
import { PROJECT_COMMANDS } from '../project-commands.js';
import { REMINDER_COMMANDS } from '../reminders/commands.js';
import { setAiTaskConfig } from '../settings/ai-config.js';
import { setDeviceLocale } from '../settings/device-locale.js';
import { setFlag } from '../settings/flags.js';
import { setSpeechProvider } from '../settings/speech-providers.js';
import { enableDebugBodies, updateSecurity } from '../settings/guarded.js';
import { updateSettings } from '../settings/update.js';
import { TAG_COMMANDS } from '../tags/commands.js';
import { WORKSPACE_COMMANDS } from '../workspace-commands.js';
import type { AnyCommand, Touches } from './define.js';
import { CommandError } from './errors.js';
import { isSame, parseArgs } from './execute.js';
import type { OfflineCommand } from './offline-inventory.js';
import type { OldUpload } from './old-uploads.js';
import type { Json } from './repo.js';

/** Every command of the product. */
export const COMMANDS: readonly AnyCommand[] = [
  updateSettings,
  setFlag,
  updateSecurity,
  enableDebugBodies,
  setDeviceLocale,
  setAiTaskConfig,
  setSpeechProvider,
  ...WORKSPACE_COMMANDS,
  ...ITEM_COMMANDS,
  ...ITEM_CREATE_COMMANDS,
  ...POSTPONE_COMMANDS,
  ...RECURRENCE_COMMANDS,
  ...SPLIT_MERGE_COMMANDS,
  ...SUBTASK_COMMANDS,
  ...TAG_COMMANDS,
  ...PROJECT_COMMANDS,
  ...PERSON_COMMANDS,
  ...PERSON_MERGE_COMMANDS,
  ...ALIAS_COMMANDS,
  ...CAPTURE_COMMANDS,
  ...NOTIFICATION_COMMANDS,
  ...REMINDER_COMMANDS,
  ...MEMORY_COMMANDS,
  ...BRIEF_COMMANDS,
  ...FOCUS_COMMANDS,
];

/**
 * Finds the command of an upload and brings its arguments to the current version, or says why a device may not run it.
 * `serverOwned` has the columns that devices never set (§2.13). Old apps and changed apps can send anything.
 */
export function resolveUpload(
  upload: { name: string; v: number; args: Json },
  serverOwned: Touches,
  commands: readonly AnyCommand[] = COMMANDS,
): { command: AnyCommand; args: Json } {
  const command = commands.find(({ name }) => name === upload.name);
  if (!command) throw new CommandError('E_UNKNOWN_COMMAND');
  if (!command.clientCallable) throw new CommandError('E_NOT_CLIENT_CALLABLE');
  const args = upgrade(command, upload);
  const forbidden = Object.keys(command.touches as Touches).flatMap((table) =>
    Object.hasOwn(serverOwned, table) ? (serverOwned[table] ?? []) : [],
  );
  const found = keysOf(args).filter((key) => forbidden.includes(key));
  if (found.length > 0) throw new CommandError('E_SERVER_OWNED', [...new Set(found)]);
  return { command, args };
}

/** A version that is too old, or newer than this server, is as unknown as a name. */
function upgrade({ v: current, upcast = {} }: AnyCommand, { v, args }: { v: number; args: Json }) {
  // A copy, so that a step cannot change what was uploaded.
  let upgraded = JSON.parse(JSON.stringify(args)) as Json;
  for (let version = v; version !== current; version += 1) {
    const step = Object.hasOwn(upcast, version) ? upcast[version] : undefined;
    if (!step) throw new CommandError('E_UNKNOWN_COMMAND');
    try {
      upgraded = step(upgraded);
    } catch {
      // It expects the arguments that the old app made, but anything can arrive.
      throw new CommandError('E_INVALID_ARGS');
    }
  }
  return upgraded;
}

/** The fields of the arguments and of their `patch`. Deeper ones are content, not columns. */
function keysOf(args: unknown): string[] {
  if (typeof args !== 'object' || args === null) return [];
  const { patch } = args as { patch?: unknown };
  return [args, typeof patch === 'object' && patch !== null ? patch : {}].flatMap(Object.keys);
}

/** The problems between the older versions of the commands and their examples. */
export function checkOldUploads(
  commands: readonly AnyCommand[],
  uploads: readonly OldUpload[],
): string[] {
  const missing = commands.flatMap(({ name, upcast = {} }) =>
    Object.keys(upcast)
      .filter((v) => !uploads.some((upload) => upload.name === name && upload.v === Number(v)))
      .map((v) => `${name}: version ${v} has no example in OLD_UPLOADS`),
  );
  const failing = uploads.flatMap((upload) => {
    const what = `${upload.name}: the example of version ${upload.v}`;
    try {
      const { command, args } = resolveUpload(upload, {}, commands);
      parseArgs(command, args);
      return isSame(args, upload.becomes) ? [] : [`${what} becomes something else`];
    } catch (error) {
      if (error instanceof CommandError) return [`${what} is refused: ${error.message}`];
      throw error;
    }
  });
  return [...missing, ...failing];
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
