// SPDX-License-Identifier: AGPL-3.0-only
// The device's side of a command: the change is visible at once, and the command waits for its upload (§3.4).
import type { z } from 'zod';
import type { Change, Command, Touches } from './define.js';
import { CommandError } from './errors.js';
import { type Environment, executeCommand } from './execute.js';
import type { Json } from './repo.js';

/** A row of the upload-only table `client_commands`. */
export interface CommandEnvelope {
  id: string;
  name: string;
  v: number;
  args: Json;
  /** The order of the commands of one device. */
  client_seq: number;
  issued_at: string;
  device_id: string;
  /** The build that made the command (`buildIdSchema`). An update can come before the upload. */
  build_id: string;
}

/** A row of the local-only table `local_action_log`, for undo before the server's history arrives. */
export interface LocalChange extends Change {
  command_id: string;
  seq: number;
  command: string;
  at: string;
}

/** In the same transaction as the Repo, so a change and its upload exist together or not at all. */
export interface Outbox {
  nextSeq: () => Promise<number>;
  addCommand: (envelope: CommandEnvelope) => Promise<void>;
  addChanges: (changes: LocalChange[]) => Promise<void>;
}

export interface Device extends Environment {
  outbox: Outbox;
  deviceId: string;
  buildId: string;
  newId: () => string;
}

/** Runs a command on the device and queues it for the server. Returns the id of the queued command. */
export async function issueCommand<Args extends z.ZodType, T extends Touches>(
  command: Command<string, Args, T>,
  args: z.input<Args>,
  { outbox, deviceId, buildId, newId, ...environment }: Device,
): Promise<string> {
  if (!command.clientCallable) throw new CommandError('E_NOT_CLIENT_CALLABLE');
  // What the server will receive. Run here with the same, so that both accept or refuse it.
  const uploaded = JSON.parse(JSON.stringify(args ?? null)) as Json;
  // The id first: the command may record it in a row (`CommandContext.commandId`).
  const id = newId();
  const changes = await executeCommand(command, uploaded as z.input<Args>, {
    ...environment,
    commandId: id,
    deviceId,
  });
  const at = environment.now.toISOString();
  await outbox.addCommand({
    id,
    name: command.name,
    v: command.v,
    // As given, not as parsed: the server parses it again.
    args: uploaded,
    client_seq: await outbox.nextSeq(),
    issued_at: at,
    device_id: deviceId,
    build_id: buildId,
  });
  await outbox.addChanges(
    changes.map((change, index) => ({
      ...change,
      command_id: id,
      seq: index + 1,
      command: command.name,
      at,
    })),
  );
  return id;
}
