// SPDX-License-Identifier: AGPL-3.0-only
import type { z } from 'zod';
import { NORMALIZED_COLUMNS } from '../sync/rows.js';
import type { Json, Row, Where } from './repo.js';

/** The tables that a command may write, with the columns. */
export type Touches = Readonly<Record<string, readonly string[]>>;

type Columns<T extends Touches, Table extends keyof T> = {
  [Column in T[Table][number]]?: Json | undefined;
};

export interface Session {
  tenantId: string;
  userId: string;
}

/** A signed-in device. Every value comes from its credential, never from what it sends. */
export interface DeviceSession extends Session {
  deviceId: string;
}

/** What a command can do. It can read every table, and write only what it declared. */
export interface CommandContext<T extends Touches = Touches> {
  session: Session;
  /** ISO 8601 text in UTC. */
  now: string;
  /**
   * When the owner acted, ISO 8601 in UTC: the device's clock when it issued the command, never after `now`. The same on
   * the device and on the server, so what depends on the day the owner acted (the next occurrence of a rule «من آخر
   * مرة», F4.3) is the same on both even when the command syncs days later. `now` where no envelope exists.
   */
  issuedAt: string;
  /**
   * The id of the command envelope being run: the same on the device and on the server, so a row that records which
   * command wrote it (`capture_requests.command_id`) is the same on both. Undefined where no envelope exists (tests).
   */
  commandId: string | undefined;
  /**
   * The device that issued the command, from its credential on the server and from the device itself when it runs there:
   * never from the arguments. Undefined where no device acts (a job, tests without one).
   */
  deviceId: string | undefined;
  /**
   * Says that the command adapted what it was asked to the current state by its own declared semantics, such as
   * `timer.start` ending the open session of another device (§3.4 rule 4). The server then answers `reconciled`.
   */
  reconcile: () => void;
  get: (table: string, id: string) => Promise<Row | undefined>;
  /** Like `get`, for a row that the command changes or bases a decision on. */
  lock: (table: string, id: string) => Promise<Row | undefined>;
  find: (table: string, where: Where) => Promise<Row[]>;
  insert: <Table extends keyof T & string>(
    table: Table,
    row: Columns<T, Table> & { id: string },
  ) => Promise<void>;
  /** Writes only the columns that differ, so edits of other columns on other devices survive (§3.4 rule 2). */
  update: <Table extends keyof T & string>(
    table: Table,
    id: string,
    patch: Columns<T, Table>,
  ) => Promise<void>;
}

export interface Command<
  Name extends string = string,
  Args extends z.ZodType = z.ZodType,
  T extends Touches = Touches,
> {
  /** `family.action`. Never renamed: old apps upload it (§3.4 rule 15). */
  name: Name;
  /** Version of the arguments. Goes up only for a breaking change. */
  v: number;
  /**
   * A strict object. It contains the id of every row that the command creates, because the server runs the command again
   * and must make the same rows.
   */
  args: Args;
  /**
   * For each older version that the server still accepts, the arguments one version later: `{ 1: (args) => … }` turns
   * version 1 into version 2. A version stays for the last 3 store releases and at least 90 days.
   */
  upcast?: Readonly<Record<number, (args: Json) => Json>>;
  touches: T;
  /** Runs offline on devices. Must be in `offline-inventory.ts` (§3.4.1). */
  clientCallable: boolean;
  /**
   * Needs a fresh step-up (§4.2), checked by the API before it runs the command. Such a command is online only. A function
   * decides by the arguments, when one field needs more than the others.
   */
  stepUp?: StepUpRule | ((args: z.output<Args>) => StepUpRule);
  run: (context: CommandContext<T>, args: z.output<Args>) => Promise<void>;
  /**
   * The command that undoes one change of this command, made from its `before` and `after` (02-architecture §5.4). The
   * undo engine (T3.4-01) validates it like any uploaded command, so it never runs a stored inverse. Missing, or
   * undefined for a change: that change cannot be undone. `null`: the inverse of another change of the same group undoes
   * this one too, as moving a project back moves its items back (`project.move`), so the engine skips it.
   */
  invert?: (change: Change) => Inverse | null | undefined;
}

/** One write of a command. An update has only the columns that changed. */
export interface Change {
  entity_type: string;
  entity_id: string;
  /** Null: the row is new. */
  before: Row | null;
  after: Row;
}

/** A command and its arguments, as a device would upload them. */
export interface Inverse {
  name: string;
  v: number;
  args: Json;
}

/**
 * A fresh proof of presence that a command needs (02-architecture §4.2): `1` (passkey, biometric, or an email code on
 * web and desktop), `2` (no email code), `adaptive`: Level 2 once the account has a passkey or a second signed-in
 * `full` device, Level 1 before, so that a single-device owner can still act, or `until_passkey`: Level 1 while the
 * account has no passkey and Level 2 after, for adding a passkey (the first one is allowed at Level 1 because nothing
 * stronger exists yet; a later one would otherwise let a mailbox take over the strongest factor).
 */
export type StepUpRule = 1 | 2 | 'adaptive' | 'until_passkey';

/** The rule of a command for its arguments, or undefined when it needs no step-up. */
export const stepUpOf = (command: AnyCommand, args: unknown): StepUpRule | undefined =>
  typeof command.stepUp === 'function' ? command.stepUp(args) : command.stepUp;

/** A command of any type, for lists. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the arguments of `run` differ per command
export type AnyCommand = Command<string, any, any>;

/** Only the server writes the history (§3.4 rule 13). */
export const HISTORY_TABLES = ['action_groups', 'action_log'];
/** Filled by the Repo. */
const STAMPED = ['id', 'tenant_id', 'created_by', 'created_at', 'updated_at'];
const NAME = /^[a-z][a-z_]*\.[a-z][A-Za-z_]*$/;

/** The one way to change data: for the screens, the agent, the pipeline and the integrations. */
export function defineCommand<
  const Name extends string,
  Args extends z.ZodType,
  const T extends Touches,
>(command: Command<Name, Args, T>): Command<Name, Args, T> {
  const fail = (problem: string) => {
    throw new TypeError(`Command ${command.name}: ${problem}`);
  };
  if (!NAME.test(command.name)) fail('the name is not of the form family.action');
  if (!Number.isInteger(command.v) || command.v < 1) fail('v is not a positive integer');
  // An offline device could queue it without the proof, and the server would run it later (§3.4.1).
  if (command.stepUp !== undefined && command.clientCallable)
    fail('a step-up command is online only');
  const older = Object.keys(command.upcast ?? {});
  const oldest = command.v - older.length;
  // From the oldest one, every version must lead to the next.
  if (oldest < 1 || older.some((v, index) => v !== String(oldest + index))) {
    fail('upcast has a gap, or a version that does not exist');
  }
  for (const [table, columns] of Object.entries(command.touches)) {
    if (HISTORY_TABLES.includes(table)) fail(`only the server writes ${table}`);
    const derived = Object.hasOwn(NORMALIZED_COLUMNS, table) ? NORMALIZED_COLUMNS[table] : {};
    const filled = columns.find(
      (column) => STAMPED.includes(column) || Object.hasOwn(derived ?? {}, column),
    );
    if (filled) fail(`the Repo fills ${table}.${filled}`);
  }
  return Object.freeze(command);
}
