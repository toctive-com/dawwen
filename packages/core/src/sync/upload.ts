// SPDX-License-Identifier: AGPL-3.0-only
// What a device sends to `POST /v1/sync/upload`, and what the server answers for each command (02-architecture §3.4).
import { z } from 'zod';
import { buildIdSchema } from '../commands/client-build.js';
import { CommandError } from '../commands/errors.js';
import type { Json } from '../commands/repo.js';
import { ERROR_CODES } from '../errors.js';
import { instantSchema } from '../instant.js';

/** The most commands in one upload. The device sends more in the next one. */
export const UPLOAD_BATCH_MAX = 50;

/**
 * Anything that JSON can hold: the body of a request is JSON already. Not `z.json()`, whose recursive schema the generated API
 * client cannot type.
 */
const jsonValue = z.unknown().refine((value) => value !== undefined, 'Required') as z.ZodType<Json>;

/** A row of `client_commands`. The arguments are JSON, not the text that the device stores. */
export const uploadedCommandSchema = z.strictObject({
  id: z.uuid(),
  // Stored in `sync_commands` also when refused, outside the savepoint of the command: only what Postgres can hold, or
  // the whole upload would fail and be sent again forever. `text` has no NUL; `v` is an `integer`.
  name: z
    .string()
    .min(1)
    .max(100)
    .refine((name) => !name.includes('\u0000')),
  v: z.int().min(1).max(2_147_483_647),
  args: jsonValue,
  client_seq: z.int().min(0),
  issued_at: instantSchema,
  /** Informative only: the server takes the device from the session. */
  device_id: z.uuid(),
  build_id: buildIdSchema,
});

export const uploadRequestSchema = z.strictObject({
  /** The clock of the device when it sent the batch, for `offline_delay_ms`. */
  sent_at: instantSchema,
  /** In `client_seq` order. */
  commands: z
    .array(uploadedCommandSchema)
    .min(1)
    .max(UPLOAD_BATCH_MAX)
    .refine(
      (commands) =>
        commands.every(
          (command, i) => i === 0 || command.client_seq > (commands[i - 1]?.client_seq ?? 0),
        ),
      { message: 'commands are not in client_seq order' },
    ),
});

export type UploadRequest = z.output<typeof uploadRequestSchema>;
export type UploadedCommand = z.output<typeof uploadedCommandSchema>;

/** `reconciled`: the server adapted the command to what it has, such as a tag that exists already (§3.4 rule 4). */
export const outcomeStatusSchema = z.enum(['applied', 'reconciled', 'rejected']);
export type OutcomeStatus = z.infer<typeof outcomeStatusSchema>;

const errorCode = z.enum(ERROR_CODES);

/** What happened to one command. The same as its row in `sync_commands`, which also reaches the device. */
export const commandOutcomeSchema = z.object({
  id: z.uuid(),
  status: outcomeStatusSchema,
  error_code: errorCode.nullable(),
  /** For `E_DEPENDENCY_REJECTED`: the first command of the chain, which was refused for its own reason (§3.4 rule 14). */
  root_command_id: z.uuid().nullable(),
  root_error_code: errorCode.nullable(),
  /** Ids of the device that the server replaced by its own: `{ device id: server id }` (§3.4 rule 11). */
  id_remap: z.record(z.uuid(), z.uuid()).nullable(),
});

export type CommandOutcome = z.infer<typeof commandOutcomeSchema>;

export const uploadResponseSchema = z.object({
  /** One per command, in the order of the request. */
  outcomes: z.array(commandOutcomeSchema),
});

export type UploadResponse = z.infer<typeof uploadResponseSchema>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How deep the arguments of a command may nest, objects and arrays counted. Far beyond any schema; it bounds the code that
 * walks the arguments, which a hostile upload could otherwise drive past the stack with a small body.
 */
export const MAX_ARGS_DEPTH = 32;

/** Arguments nested deeper than `MAX_ARGS_DEPTH`. Walks without recursion, so any upload can be asked. */
export function isTooDeep(args: Json): boolean {
  const stack: [Json, number][] = [[args, 0]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [value, depth] = next;
    if (value === null || typeof value !== 'object') continue;
    if (depth >= MAX_ARGS_DEPTH) return true;
    for (const child of Object.values(value)) stack.push([child, depth + 1]);
  }
  return false;
}

/**
 * Every id in the arguments of a command, at any depth up to `MAX_ARGS_DEPTH`, in lower case and once each. Deeper
 * values are not looked at: such arguments are refused (`remapIds`).
 */
export function idsIn(args: Json): string[] {
  const ids = new Set<string>();
  const visit = (value: Json, depth: number): void => {
    if (typeof value === 'string') {
      if (UUID.test(value)) ids.add(value.toLowerCase());
    } else if (value !== null && typeof value === 'object' && depth < MAX_ARGS_DEPTH) {
      for (const child of Object.values(value)) visit(child, depth + 1);
    }
  };
  visit(args, 0);
  return [...ids];
}

/**
 * The arguments with every id of `remap` replaced, at any depth. Keys stay: they are names, not references. Arguments
 * nested deeper than `MAX_ARGS_DEPTH` are refused with `E_INVALID_ARGS`, like any other arguments no command accepts.
 */
export function remapIds(args: Json, remap: Readonly<Record<string, string>>): Json {
  if (isTooDeep(args)) throw new CommandError('E_INVALID_ARGS');
  const walk = (value: Json): Json => {
    if (typeof value === 'string') {
      const key = value.toLowerCase();
      return Object.hasOwn(remap, key) ? (remap[key] ?? value) : value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  return walk(args);
}
