// SPDX-License-Identifier: AGPL-3.0-only
import type { z } from 'zod';
import type { Change, Command, CommandContext, Session, Touches } from './define.js';
import type { Layer2Result } from '../memory/sensitivity.js';
import { CommandError } from './errors.js';
import type { Json, Repo, Row } from './repo.js';

export interface Environment {
  /** Bound to a transaction. When the command fails, the caller rolls it back. */
  repo: Repo;
  session: Session;
  now: Date;
  /** When the device issued the command (`CommandContext.issuedAt`); clamped to `now`, which it defaults to. */
  issuedAt?: Date | undefined;
  /** The id of the command envelope (`CommandContext.commandId`). */
  commandId?: string | undefined;
  /**
   * Server only: layer 2 of the fact sensitivity check (`facts.sensitivity`) for the fact texts of this command, by the
   * exact text the command parses (trimmed), run before the transaction (`CommandContext.factSensitivity`). Devices
   * never have it, and a command's arguments can never carry it.
   */
  factChecks?: ReadonlyMap<string, Layer2Result> | undefined;
}

/** A text the server did not check: fail closed (E3 F3.6 Behavior 4a). */
const UNCHECKED: Layer2Result = { status: 'failed', reason: 'no_chain' };

/** Checks the arguments without running the command. The error names fields, not values. */
export function parseArgs<Args extends z.ZodType>(
  command: { args: Args },
  args: unknown,
): z.output<Args> {
  const parsed = command.args.safeParse(args);
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys'
      ? // Keys come from outside, so they can be anything.
        [[...issue.path.map(String), '(unknown field)'].join('.')]
      : [issue.path.map(String).join('.')],
  );
  throw new CommandError('E_INVALID_ARGS', [...new Set(fields)].filter(Boolean));
}

/** Runs a command and returns what it changed. The same code runs on devices and on the server. */
export async function executeCommand<Args extends z.ZodType, T extends Touches>(
  command: Command<string, Args, T>,
  args: z.input<Args>,
  { repo, session, now, issuedAt, commandId, factChecks }: Environment,
): Promise<Change[]> {
  const parsed = parseArgs(command, args);
  const changes: Change[] = [];

  const declared = (table: string, values: Readonly<Record<string, Json | undefined>>): Row => {
    const columns: readonly string[] = Object.hasOwn(command.touches, table)
      ? (command.touches[table] ?? [])
      : [];
    const row: Row = {};
    for (const [column, value] of Object.entries(values)) {
      if (value === undefined) continue;
      if (!columns.includes(column)) {
        throw new TypeError(`Command ${command.name} did not declare ${table}.${column}`);
      }
      row[column] = value;
    }
    return row;
  };

  const context: CommandContext = {
    session,
    now: now.toISOString(),
    // A device clock ahead of the server's never dates an action in the future.
    issuedAt: (issuedAt && issuedAt.getTime() < now.getTime() ? issuedAt : now).toISOString(),
    commandId,
    factSensitivity: (text) => factChecks?.get(text) ?? UNCHECKED,
    get: (table, id) => repo.get(table, id),
    lock: (table, id) => repo.get(table, id, { lock: true }),
    find: (table, where) => repo.find(table, where),
    insert: async (table, { id, ...values }) => {
      const row = declared(table, values);
      await repo.insert(table, { ...row, id });
      changes.push({ entity_type: table, entity_id: id, before: null, after: row });
    },
    update: async (table, id, patch) => {
      const wanted = declared(table, patch);
      const current = await repo.get(table, id, { lock: true });
      if (!current) throw new CommandError('E_NOT_FOUND', [table]);
      const different = Object.keys(wanted).filter(
        (column) => !isSame(current[column] ?? null, wanted[column] ?? null),
      );
      if (different.length === 0) return;
      const pick = (row: Row) =>
        Object.fromEntries(different.map((column) => [column, row[column] ?? null]));
      const after = pick(wanted);
      await repo.update(table, id, after);
      changes.push({ entity_type: table, entity_id: id, before: pick(current), after });
    },
  };
  await command.run(context, parsed);
  return changes;
}

/** Postgres returns the keys of JSON in another order than they were written. */
export function isSame(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => isSame(value, b[index] ?? null))
    );
  }
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && isSame(a[key] ?? null, b[key] ?? null))
  );
}
