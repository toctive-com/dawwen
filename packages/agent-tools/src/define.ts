// SPDX-License-Identifier: AGPL-3.0-only
// The server half of a tool (E3 F3.2 Behavior 1, 02-architecture §5.2): what a call runs and what the model sees of
// the result. A tool is a thin wrapper: a write runs a `core` command, the same one the screens run; a read runs a
// query. The executor (T3.2-03) validates, authorizes, decides the risk and records the action group around it.
import type { AnyCommand, Change, ClientAction, CommandContext, Json, Session } from '@dawwen/core';
import type { z } from 'zod';
import type { Escalation } from './executor/outcome.js';
import type { RiskContext, ToolInput, ToolSchema } from './schema/index.js';

/** What the executor knows when it turns a call into command arguments. */
export interface CallContext extends RiskContext {
  session: Session;
  /** ISO 8601 text in UTC. */
  now: string;
  /** A new row id. Every id of a new row is in the command's arguments (docs/commands.md). */
  newId: () => string;
}

/** What a read query may do: read any row of the tenant, write nothing. */
export interface QueryContext
  extends RiskContext, Pick<CommandContext, 'session' | 'now' | 'get' | 'find'> {}

/**
 * What a write tool's `project` sees: the changes of its command calls, in order, in the one action group of the call.
 * Only the changes, so that a replayed call (same idempotency key) projects the same result from `action_log` without
 * running again (E3 F3.2 Behavior 3, AC4). The id of a new row is in the change whose `before` is null.
 */
export interface CommandToolResult {
  changes: readonly Change[];
}

/** The server half of a write tool. */
export interface CommandImplementation<Input extends ToolInput, Command extends AnyCommand> {
  command: Command;
  /**
   * The arguments of each command call, all run in the one action group of the call (02 §5.4): `items.complete` with
   * six items is six calls of the command. Handles in the input are already resolved to ids (F3.2 Behavior 3a).
   */
  args: (input: z.output<Input>, context: CallContext) => readonly z.input<Command['args']>[];
  /**
   * The compact result the model reads (F3.2 Behavior 6). It names entities with `entityRef(kind, id)`, which the
   * executor shows the model as handles (Behavior 3a): no raw id.
   */
  project: (result: CommandToolResult, input: z.output<Input>) => Json;
  /**
   * Asks the owner before every run, whatever the risk and the arguments: `people.create` is always a create-or-merge
   * card (D-050). The escalation names why; `card` reads what the card shows besides the preview, when the call is
   * held. An approved call runs like any other.
   */
  confirm?: {
    escalation: Extract<Escalation, 'new_person'>;
    card: (context: QueryContext, input: z.output<Input>) => Promise<Json>;
  };
}

/** The server half of a read tool. */
export interface QueryImplementation<Input extends ToolInput, Result> {
  query: (context: QueryContext, input: z.output<Input>) => Promise<Result>;
  /** The compact result the model reads, entities as `entityRef(kind, id)` (see `CommandImplementation.project`). */
  project: (result: Result, input: z.output<Input>) => Json;
  /**
   * What the device does after the result (the `client_action` of the F3.2 catalog): `workspaces.switch` sets the
   * active scope. Real ids, for the client; the model reads the same directive in `project`, with handles. Only a read
   * has one: it changes what a device shows, never data.
   */
  clientAction?: (result: Result, input: z.output<Input>) => ClientAction | null;
  /**
   * What the screens show of the result besides the text, with real ids (F3.2 Behavior 3a "UI"): the chips of a
   * question, a deep link. Null: nothing.
   */
  ui?: (result: Result, input: z.output<Input>) => Json | null;
  /**
   * Runs even when the conversation's workspace is gone (deleted since the conversation began), in the portfolio:
   * `workspaces.list` and `workspaces.switch` are how the owner leaves it. Every other tool is refused as `not_found`
   * there, so nothing reads or writes in a workspace that no longer exists.
   */
  runsWithoutWorkspace?: true;
}

export type CommandTool<
  Name extends string = string,
  Input extends ToolInput = ToolInput,
  Command extends AnyCommand = AnyCommand,
> = Readonly<ToolSchema<Name, Input> & { kind: 'command' } & CommandImplementation<Input, Command>>;

export type QueryTool<
  Name extends string = string,
  Input extends ToolInput = ToolInput,
  Result = unknown,
> = Readonly<ToolSchema<Name, Input> & { kind: 'query' } & QueryImplementation<Input, Result>>;

/** A tool of any input, for lists. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- inputs, commands and results differ per tool
export type AnyTool = CommandTool<string, any, AnyCommand> | QueryTool<string, any, any>;

/**
 * Binds a schema of `defineToolSchema` to what it runs. Throws for a tool the executor could not trust: a read that
 * writes, a write that runs no command, a read that escalates.
 */
export function defineTool<
  const Name extends string,
  Input extends ToolInput,
  Command extends AnyCommand,
>(
  schema: Readonly<ToolSchema<Name, Input>>,
  implementation: CommandImplementation<Input, Command>,
): CommandTool<Name, Input, Command>;
export function defineTool<const Name extends string, Input extends ToolInput, Result>(
  schema: Readonly<ToolSchema<Name, Input>>,
  implementation: QueryImplementation<Input, Result>,
): QueryTool<Name, Input, Result>;
export function defineTool(
  schema: Readonly<ToolSchema>,
  implementation:
    CommandImplementation<ToolInput, AnyCommand> | QueryImplementation<ToolInput, unknown>,
): AnyTool {
  const fail = (problem: string): never => {
    throw new TypeError(`Tool ${schema.name}: ${problem}`);
  };
  // The checks of the schema ran there; a hand-made copy would skip them.
  if (!Object.isFrozen(schema)) fail('define the schema with defineToolSchema');
  const runs = 'command' in implementation;
  if (runs === 'query' in implementation) fail('give either a command or a query');
  if (typeof implementation.project !== 'function') fail('project is missing');
  if ('command' in implementation) {
    const { command, args } = implementation;
    if (typeof command?.name !== 'string' || typeof command.run !== 'function')
      fail('the command is not a core command');
    if (typeof args !== 'function') fail('args is missing');
    const { confirm } = implementation;
    if (confirm !== undefined && typeof confirm.card !== 'function')
      fail('confirm.card is missing');
    // A change of data is at least a write (02 §5.3), whatever its arguments.
    if (schema.tier === 'read') fail(`it runs ${command.name}, so its tier is not read`);
    return Object.freeze({ ...schema, kind: 'command' as const, ...implementation });
  }
  if (typeof implementation.query !== 'function') fail('the query is not a function');
  for (const part of ['clientAction', 'ui'] as const) {
    const given: unknown = implementation[part];
    if (given !== undefined && typeof given !== 'function') fail(`${part} is not a function`);
  }
  const { runsWithoutWorkspace } = implementation;
  if (runsWithoutWorkspace !== undefined && runsWithoutWorkspace !== true) {
    fail('runsWithoutWorkspace is true or absent');
  }
  // A query changes nothing, so there is nothing to confirm and nothing to escalate.
  if (schema.tier !== 'read') fail('a query is a read');
  if (schema.risk) fail('a read does not escalate');
  return Object.freeze({ ...schema, kind: 'query' as const, ...implementation });
}
