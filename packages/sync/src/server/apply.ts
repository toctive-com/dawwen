// SPDX-License-Identifier: AGPL-3.0-only
// The command executor of `POST /v1/sync/upload` (02-architecture §3.4). Devices upload the commands they ran offline;
// the server runs each one again on its own data and decides.
import { createHash } from 'node:crypto';
import {
  type AnyCommand,
  COMMANDS,
  CommandError,
  type CommandOutcome,
  type DeviceSession,
  type ErrorCode,
  idsIn,
  isTooDeep,
  type Json,
  MAX_ARGS_DEPTH,
  remapIds,
  resolveUpload,
  type Touches,
  type UploadedCommand,
  type UploadRequest,
} from '@dawwen/core';
import {
  type Database,
  DatabaseError,
  type JobQueue,
  NaturalKeyMatch,
  runCommands,
  schema,
  serverOwnedColumns,
  type Transaction,
} from '@dawwen/db';
import { and, arrayOverlaps, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';

const { sync_commands } = schema;

export interface UploadOptions {
  db: Database;
  /** Who uploads. From the session, never from the request (§3.4 rule 13). */
  session: DeviceSession;
  /** The server's clock: `received_at`, and `now` of the commands. */
  now: () => Date;
  newId: () => string;
  /** Where the jobs of commands go, in the upload's transaction: `capture.process` of a typed capture (§3.5). */
  jobs: JobQueue;
  /** For tests. */
  commands?: readonly AnyCommand[];
}

type SyncCommandRow = typeof sync_commands.$inferInsert;

/** Separates the uploads of one device from each other, and from the advisory locks of other code. */
const DEVICE_LOCK = 0x5359_4e43; // "SYNC"

/**
 * How long earlier outcomes of a device matter for its next uploads: as long as it keeps commands that the server refused
 * (`replayRejected()` of @dawwen/core), so every command that it can still send meets them.
 */
const PENDING_DAYS = 30;

let serverOwned: Touches | undefined;

/**
 * Runs one upload in one transaction of the tenant. Each command runs in its own savepoint, so a refusal undoes only that
 * command. Returns one outcome per command, in order. Throws only when the whole batch failed and nothing was kept: the
 * device then sends it again, which is safe (rule 10).
 */
export async function applyUpload(
  { db, session, now, newId, jobs, commands = COMMANDS }: UploadOptions,
  upload: UploadRequest,
): Promise<CommandOutcome[]> {
  const owned = (serverOwned ??= serverOwnedColumns());
  const { tenantId, userId, deviceId } = session;
  return db.withTenant({ tenantId, userId }, async (tx) => {
    // Two uploads of one device, such as a retry while the first is still running, take turns.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${DEVICE_LOCK}, hashtext(${deviceId}))`);
    const since = new Date(now().getTime() - PENDING_DAYS * 86_400_000);
    // The device may send commands that use its own ids before it has seen the remaps of earlier uploads.
    const batch: Batch = { remap: await remapsOf(tx, deviceId, since), rejected: new Map(), since };
    const outcomes: CommandOutcome[] = [];
    for (const uploaded of upload.commands) {
      const received = now();
      const stored = await storedOutcome(tx, uploaded.id);
      if (stored) {
        // A repeated command: its remap still applies to the commands after it.
        Object.assign(batch.remap, stored.id_remap);
        outcomes.push(stored);
        continue;
      }
      const row: SyncCommandRow = {
        id: uploaded.id,
        tenant_id: tenantId,
        user_id: userId,
        device_id: deviceId,
        name: uploaded.name,
        v: uploaded.v,
        build_id: uploaded.build_id,
        args_hash: hashOf(uploaded.args),
        client_seq: uploaded.client_seq,
        issued_at: new Date(uploaded.issued_at),
        sent_at: new Date(upload.sent_at),
        received_at: received,
        offline_delay_ms: Date.parse(upload.sent_at) - Date.parse(uploaded.issued_at),
        status: 'applied',
      };
      const context: CommandContext = {
        tx,
        session,
        commands,
        owned,
        newId,
        jobs,
        received,
        batch,
        row,
      };
      outcomes.push(await applyOne(context, uploaded));
    }
    return outcomes;
  });
}

interface Batch {
  /** Ids of the device that the server replaced, in this batch or in earlier uploads (rule 11). */
  remap: Record<string, string>;
  /** The ids in the arguments of commands refused in this batch, with the command that started the refusal (rule 14). */
  rejected: Map<string, Root>;
  /** The oldest outcome of an earlier upload that still matters. */
  since: Date;
}

interface Root {
  commandId: string;
  code: ErrorCode;
}

interface CommandContext {
  tx: Transaction;
  session: DeviceSession;
  commands: readonly AnyCommand[];
  owned: Touches;
  newId: () => string;
  jobs: JobQueue;
  received: Date;
  batch: Batch;
  row: SyncCommandRow;
}

/** The outcome was stored in the meantime: by the same command earlier in this batch, or by another upload. */
class AlreadyDecided extends Error {
  constructor(readonly outcome: CommandOutcome) {
    super('Already decided');
  }
}

async function applyOne(
  context: CommandContext,
  uploaded: UploadedCommand,
): Promise<CommandOutcome> {
  const { tx, session, commands, owned, newId, jobs, received, batch, row } = context;
  let args = uploaded.args;
  try {
    // A row that an earlier command of this batch merged into an existing one now has the id of the server. Inside the
    // try: arguments that cannot be walked are a refusal of this command, not a failure of the batch.
    args = remapIds(uploaded.args, batch.remap);
    return await tx.transaction(async (savepoint) => {
      const resolved = resolveUpload({ name: uploaded.name, v: uploaded.v, args }, owned, commands);
      const { groupId: group, reconciled } = await runCommands(
        savepoint,
        [{ command: resolved.command, args: resolved.args }],
        {
          session: { tenantId: session.tenantId, userId: session.userId },
          origin: {
            source: 'ui',
            actor: { kind: 'user', user_id: session.userId, device_id: session.deviceId },
            ref: { command_id: uploaded.id },
          },
          now: received,
          issuedAt: row.issued_at,
          deviceId: session.deviceId,
          newId,
          jobs,
        },
      );
      // The command's own semantics adapted it to what the server has (§3.4 rule 4), such as `timer.start`.
      return store(savepoint, {
        ...row,
        action_group_id: group ?? null,
        ...(reconciled ? { status: 'reconciled' as const } : {}),
      });
    });
  } catch (error) {
    if (error instanceof AlreadyDecided) return error.outcome;
    if (error instanceof NaturalKeyMatch) {
      // The server keeps its row; the device learns the id of it (rule 11). The command made nothing else.
      batch.remap[error.newId.toLowerCase()] = error.existingId;
      return storeOrReplay(tx, {
        ...row,
        status: 'reconciled',
        id_remap: { [error.newId.toLowerCase()]: error.existingId },
      });
    }
    const code = rejectionOf(error);
    if (!code) throw error;
    const ids = idsIn(args);
    const root = code === 'E_NOT_FOUND' ? await dependencyOf(context, ids) : undefined;
    const own: Root = root ?? { commandId: uploaded.id, code };
    for (const id of ids) if (!batch.rejected.has(id)) batch.rejected.set(id, own);
    return storeOrReplay(tx, {
      ...row,
      status: 'rejected',
      error_code: root ? 'E_DEPENDENCY_REJECTED' : code,
      root_command_id: root?.commandId ?? null,
      root_error_code: root?.code ?? null,
      arg_ids: ids,
    });
  }
}

/**
 * Why the command failed, when it is a refusal and not a failure of the system. A missing row behind a foreign key is
 * `E_NOT_FOUND`, so it can lead to the command that should have made it.
 */
function rejectionOf(error: unknown): ErrorCode | undefined {
  if (error instanceof CommandError) return error.code;
  if (!(error instanceof DatabaseError) || !error.code) return undefined;
  if (error.code === '23503') return 'E_NOT_FOUND';
  if (error.code === '23505') return 'E_CONFLICT_NATURAL_KEY';
  // A check, a missing value or a value that the column cannot hold: the data, not the system.
  if (['23502', '23514', '23P01'].includes(error.code) || error.code.startsWith('22')) {
    return 'E_INVALID_REQUEST';
  }
  return undefined;
}

/**
 * The refused command that this one needs: one whose arguments have an id that this command names, in this batch or in an
 * earlier upload of the same device (rule 14). Asked only when a row was missing, so a refused command that merely named
 * an existing row does not take the commands after it along.
 */
async function dependencyOf(
  { tx, session, batch }: CommandContext,
  ids: readonly string[],
): Promise<Root | undefined> {
  for (const id of ids) {
    const root = batch.rejected.get(id);
    if (root) return root;
  }
  if (ids.length === 0) return undefined;
  const [earlier] = await tx
    .select({
      id: sync_commands.id,
      error_code: sync_commands.error_code,
      root_command_id: sync_commands.root_command_id,
      root_error_code: sync_commands.root_error_code,
    })
    .from(sync_commands)
    .where(
      and(
        eq(sync_commands.device_id, session.deviceId),
        eq(sync_commands.status, 'rejected'),
        gte(sync_commands.received_at, batch.since),
        arrayOverlaps(sync_commands.arg_ids, [...ids]),
      ),
    )
    .orderBy(desc(sync_commands.received_at))
    .limit(1);
  if (!earlier?.error_code) return undefined;
  return earlier.root_command_id && earlier.root_error_code
    ? { commandId: earlier.root_command_id, code: earlier.root_error_code }
    : { commandId: earlier.id, code: earlier.error_code };
}

/** The remaps of the reconciled commands of a device. */
async function remapsOf(
  tx: Transaction,
  deviceId: string,
  since: Date,
): Promise<Record<string, string>> {
  const rows = await tx
    .select({ id_remap: sync_commands.id_remap })
    .from(sync_commands)
    .where(
      and(
        eq(sync_commands.device_id, deviceId),
        eq(sync_commands.status, 'reconciled'),
        isNotNull(sync_commands.id_remap),
        gte(sync_commands.received_at, since),
      ),
    )
    .orderBy(sync_commands.received_at);
  return Object.assign({}, ...rows.map(({ id_remap }) => id_remap)) as Record<string, string>;
}

/** Inside the savepoint of an applied command, so its changes and its outcome exist together. */
async function store(tx: Transaction, row: SyncCommandRow): Promise<CommandOutcome> {
  const inserted = await tx
    .insert(sync_commands)
    .values(row)
    .onConflictDoNothing()
    .returning({ id: sync_commands.id });
  if (inserted.length > 0) return outcomeOf(row);
  throw new AlreadyDecided(await decided(tx, row.id));
}

async function storeOrReplay(tx: Transaction, row: SyncCommandRow): Promise<CommandOutcome> {
  try {
    return await store(tx, row);
  } catch (error) {
    if (error instanceof AlreadyDecided) return error.outcome;
    throw error;
  }
}

/**
 * The outcome of a command whose row exists already. Not visible: the id belongs to a command of another tenant. That can
 * only be a device that copies ids, so it gets a refusal that is not stored.
 */
async function decided(tx: Transaction, id: string): Promise<CommandOutcome> {
  return (
    (await storedOutcome(tx, id)) ?? {
      id,
      status: 'rejected',
      error_code: 'E_ALREADY_EXISTS',
      root_command_id: null,
      root_error_code: null,
      id_remap: null,
    }
  );
}

async function storedOutcome(tx: Transaction, id: string): Promise<CommandOutcome | undefined> {
  const [row] = await tx
    .select({
      id: sync_commands.id,
      status: sync_commands.status,
      error_code: sync_commands.error_code,
      root_command_id: sync_commands.root_command_id,
      root_error_code: sync_commands.root_error_code,
      id_remap: sync_commands.id_remap,
    })
    .from(sync_commands)
    .where(eq(sync_commands.id, id));
  return row && outcomeOf(row);
}

function outcomeOf(row: Pick<SyncCommandRow, keyof CommandOutcome>): CommandOutcome {
  return {
    id: row.id,
    status: row.status,
    error_code: row.error_code ?? null,
    root_command_id: row.root_command_id ?? null,
    root_error_code: row.root_error_code ?? null,
    id_remap: row.id_remap ?? null,
  };
}

/**
 * The arguments as uploaded. To see whether a repeated id carries the same command; the arguments are not kept here.
 * Arguments too deep for any command are refused, and `JSON.stringify` could overflow the stack on them: they get one
 * hash for all.
 */
function hashOf(args: Json): string {
  const text = isTooDeep(args) ? `nested deeper than ${MAX_ARGS_DEPTH}` : JSON.stringify(args);
  return createHash('sha256').update(text).digest('hex');
}
