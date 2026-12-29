// SPDX-License-Identifier: AGPL-3.0-only
// The aliases that follow from names (E4 F4.1 Behavior 3, T4.1-03). Devices never write `entity_aliases`: the server
// derives them while it applies a command, in the same transaction, so they cannot differ from the names.
import {
  ALIASED_TABLES,
  aliasNormOf,
  aliasTextsOf,
  type Change,
  detectScript,
  RENAMED_ALIAS_DAYS,
  type Row,
} from '@dawwen/core';
import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { entity_aliases } from '../schema/index.js';

export interface AliasOptions {
  tenantId: string;
  now: Date;
  newId: () => string;
}

const DAY_MS = 86_400_000;

/** Any row object: a command's, or one that sign-up or the seed inserts. */
type Named = Readonly<Record<string, unknown>>;

/** What happened to the names of a row. */
export interface NameChange {
  /** The row is new, so it has no aliases yet. */
  fresh: boolean;
  /** The names it had before, in the columns that changed. */
  replaced: readonly string[];
}

/** A row that a command or sign-up just inserted. */
export const NEW_ROW: NameChange = { fresh: true, replaced: [] };

/**
 * Writes the names of a row as its aliases (`source='user'`, weight 1, the script detected), and gives the names it
 * `replaced` the 90 days of a renamed alias. A name written again renews its row, also an old name that comes back.
 * An insert outside a command, such as the Personal workspace of sign-up, calls it with `NEW_ROW`.
 */
export async function writeAliases(
  tx: Transaction,
  table: string,
  row: Named & { id: string },
  { fresh, replaced }: NameChange,
  { tenantId, now, newId }: AliasOptions,
): Promise<void> {
  const aliased = Object.hasOwn(ALIASED_TABLES, table) ? ALIASED_TABLES[table] : undefined;
  if (!aliased) return;
  const key = { tenant_id: tenantId, entity_type: aliased.entity_type, entity_id: row.id };
  // By folded text, the main name first: "المطعم" and "المطعّم" are one alias, as "الواد حسن" and "حسن" of a person.
  const normOf = (alias: string) => aliasNormOf(aliased.entity_type, alias);
  const names = new Map<string, string>();
  for (const alias of aliasTextsOf(aliased, row)) {
    const norm = normOf(alias);
    if (norm !== '' && !names.has(norm)) names.set(norm, alias);
  }

  if (names.size > 0) {
    const insert = tx.insert(entity_aliases).values(
      [...names].map(([alias_norm, alias]) => ({
        ...key,
        id: newId(),
        workspace_id: aliased.workspace === 'self' ? row.id : null,
        alias,
        alias_norm,
        script: detectScript(alias),
        source: 'user' as const,
      })),
    );
    // Sign-up may insert but not update: a new row has nothing to update.
    await (fresh
      ? insert.onConflictDoNothing()
      : insert.onConflictDoUpdate({
          target: [
            entity_aliases.tenant_id,
            entity_aliases.entity_type,
            entity_aliases.entity_id,
            entity_aliases.alias_norm,
          ],
          // The name is the owner's now, whoever guessed the spelling first.
          set: {
            alias: sql`excluded.alias`,
            script: sql`excluded.script`,
            weight: 1,
            source: 'user',
            provenance: 'owner',
            expires_at: null,
          },
        }));
  }

  const old = [...new Set(replaced.map(normOf))].filter((norm) => norm !== '' && !names.has(norm));
  if (old.length === 0) return;
  await tx
    .update(entity_aliases)
    .set({ expires_at: new Date(now.getTime() + RENAMED_ALIAS_DAYS * DAY_MS) })
    .where(
      and(
        eq(entity_aliases.tenant_id, key.tenant_id),
        eq(entity_aliases.entity_type, key.entity_type),
        eq(entity_aliases.entity_id, key.entity_id),
        inArray(entity_aliases.alias_norm, old),
        isNull(entity_aliases.expires_at),
      ),
    );
}

/**
 * The aliases of what a command changed: for each new row of an aliased table, and each update of one of its name
 * columns, the row as it is now. A row that is deleted takes its aliases out of routing, and one that comes back brings
 * them back (F4.4 Behavior 8). `get` reads it in the command's transaction.
 */
export async function deriveAliases(
  tx: Transaction,
  changes: readonly Change[],
  get: (table: string, id: string) => Promise<Row | undefined>,
  options: AliasOptions,
): Promise<void> {
  for (const { entity_type: table, entity_id: id, before, after } of changes) {
    const aliased = Object.hasOwn(ALIASED_TABLES, table) ? ALIASED_TABLES[table] : undefined;
    if (!aliased) continue;
    const deleted = Object.hasOwn(after, 'deleted_at') ? after['deleted_at'] : undefined;
    if (typeof deleted === 'string') {
      await expireAliases(tx, aliased.entity_type, id, options);
      continue;
    }
    const deletedAt = before?.['deleted_at'];
    const restored = deleted === null && typeof deletedAt === 'string';
    if (restored) await reviveAliases(tx, aliased.entity_type, id, deletedAt, options);
    const named = aliased.columns.filter((column) => Object.hasOwn(after, column));
    if (before !== null && named.length === 0 && !restored) continue;
    const row = await get(table, id);
    if (!row) continue;
    await writeAliases(
      tx,
      table,
      { ...row, id },
      before
        ? { fresh: false, replaced: aliasTextsOf({ ...aliased, columns: named }, before) }
        : NEW_ROW,
      options,
    );
  }
}

/** The aliases of an entity that still route: without an end, or with one to come. */
type EntityType = typeof entity_aliases.$inferSelect.entity_type;

const routing = (tenantId: string, entityType: EntityType, entityId: string, now: Date) =>
  and(
    eq(entity_aliases.tenant_id, tenantId),
    eq(entity_aliases.entity_type, entityType),
    eq(entity_aliases.entity_id, entityId),
    or(isNull(entity_aliases.expires_at), gt(entity_aliases.expires_at, now)),
  );

/**
 * A deleted entity routes no more: every alias of it ends now, the moment of the delete, which a restore looks for.
 * The retention purges them (02 §9.4) unless the entity comes back first.
 */
async function expireAliases(
  tx: Transaction,
  entityType: EntityType,
  entityId: string,
  { tenantId, now }: AliasOptions,
): Promise<void> {
  await tx
    .update(entity_aliases)
    .set({ expires_at: now })
    .where(routing(tenantId, entityType, entityId, now));
}

/** The aliases that ended with the delete of the entity route again. Its names are written again after this. */
async function reviveAliases(
  tx: Transaction,
  entityType: EntityType,
  entityId: string,
  deletedAt: string,
  { tenantId }: AliasOptions,
): Promise<void> {
  await tx
    .update(entity_aliases)
    .set({ expires_at: null })
    .where(
      and(
        eq(entity_aliases.tenant_id, tenantId),
        eq(entity_aliases.entity_type, entityType),
        eq(entity_aliases.entity_id, entityId),
        eq(entity_aliases.expires_at, new Date(deletedAt)),
      ),
    );
}
