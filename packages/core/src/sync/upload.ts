// SPDX-License-Identifier: AGPL-3.0-only
// What a device sends to `POST /v1/sync/upload`, and what the server answers for each command (02-architecture §3.4).
import { z } from 'zod';
import { buildIdSchema } from '../commands/client-build.js';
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
  name: z.string().min(1).max(100),
  v: z.int().min(1),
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

/** Every id in the arguments of a command, at any depth, in lower case and once each. */
export function idsIn(args: Json): string[] {
  const ids = new Set<string>();
  const visit = (value: Json): void => {
    if (typeof value === 'string') {
      if (UUID.test(value)) ids.add(value.toLowerCase());
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value !== null && typeof value === 'object') {
      Object.values(value).forEach(visit);
    }
  };
  visit(args);
  return [...ids];
}

/** The arguments with every id of `remap` replaced, at any depth. Keys stay: they are names, not references. */
export function remapIds(args: Json, remap: Readonly<Record<string, string>>): Json {
  if (typeof args === 'string') {
    const key = args.toLowerCase();
    return Object.hasOwn(remap, key) ? (remap[key] ?? args) : args;
  }
  if (Array.isArray(args)) return args.map((value) => remapIds(value, remap));
  if (args !== null && typeof args === 'object') {
    return Object.fromEntries(
      Object.entries(args).map(([key, value]) => [key, remapIds(value, remap)]),
    );
  }
  return args;
}
