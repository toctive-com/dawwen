// SPDX-License-Identifier: AGPL-3.0-only
// The aliases that follow from names (E4 F4.1 Behavior 3, T4.1-03) and their variants (E2 F2.6 Behavior 5, T2.6-02).
// Devices never write `entity_aliases`: the server derives them while it applies a command, in the same transaction, so
// they cannot differ from the names.
import {
  type AliasedTable,
  ALIASED_TABLES,
  aliasNormOf,
  aliasTextsOf,
  aliasVariants,
  type AliasVariant,
  type Change,
  detectScript,
  RENAMED_ALIAS_DAYS,
  type Row,
} from '@dawwen/core';
import { and, eq, gt, inArray, isNotNull, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import type { Transaction } from '../database.js';
import { entity_aliases, people } from '../schema/index.js';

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

/** The workspace of the aliases of a row (`AliasedTable.workspace`). */
function workspaceOf(aliased: AliasedTable, row: Named & { id: string }): string | null {
  if (aliased.workspace === 'self') return row.id;
  if (aliased.workspace === 'none') return null;
  const workspace = row['workspace_id'];
  return typeof workspace === 'string' ? workspace : null;
}

/** The variants of names (F2.6 Behavior 5) by folded text, the strongest of each, without the names themselves. */
function variantsOf(
  entityType: AliasedTable['entity_type'],
  texts: readonly string[],
  names: ReadonlySet<string>,
): Map<string, AliasVariant> {
  const variants = new Map<string, AliasVariant>();
  for (const text of texts) {
    for (const variant of aliasVariants(entityType, text)) {
      if (names.has(variant.alias_norm)) continue;
      const known = variants.get(variant.alias_norm);
      if (!known || known.weight < variant.weight) variants.set(variant.alias_norm, variant);
    }
  }
  return variants;
}

/**
 * A pipeline row that may change: not one that the owner ended (an alias removed, a deleted entity), whose end has come.
 * An old name's variant in its 90 days may come back.
 */
const changeablePipelineRow = (now: Date): SQL =>
  and(
    eq(entity_aliases.source, 'pipeline'),
    or(isNull(entity_aliases.expires_at), gt(entity_aliases.expires_at, now)),
  ) as SQL;

/**
 * Writes the names of a row as its aliases (`source='user'`, weight 1, the script detected) and their variants
 * (`source='pipeline'`, `provenance='owner'`, the weight of `aliasVariants`), and gives the names it `replaced`, with
 * their variants, the 90 days of a renamed alias. A name written again renews its row, also an old name that comes
 * back. A variant never replaces a name, nor a row of the owner or of a correction with the same text, and one that
 * the owner removed stays removed. An insert outside a command, such as the Personal workspace of sign-up, calls it
 * with `NEW_ROW`.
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
  const workspace_id = workspaceOf(aliased, row);
  // By folded text, the main name first: "المطعم" and "المطعّم" are one alias, as "الواد حسن" and "حسن" of a person.
  const normOf = (alias: string) => aliasNormOf(aliased.entity_type, alias);
  const texts = aliasTextsOf(aliased, row);
  const names = new Map<string, string>();
  for (const alias of texts) {
    const norm = normOf(alias);
    if (norm !== '' && !names.has(norm)) names.set(norm, alias);
  }
  const variants = variantsOf(aliased.entity_type, texts, new Set(names.keys()));
  const target = [
    entity_aliases.tenant_id,
    entity_aliases.entity_type,
    entity_aliases.entity_id,
    entity_aliases.alias_norm,
  ];

  if (names.size > 0) {
    const insert = tx.insert(entity_aliases).values(
      [...names].map(([alias_norm, alias]) => ({
        ...key,
        id: newId(),
        workspace_id,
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
          target,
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

  if (variants.size > 0) {
    const insert = tx.insert(entity_aliases).values(
      [...variants.values()].map(({ alias, alias_norm, script, weight }) => ({
        ...key,
        id: newId(),
        workspace_id,
        alias,
        alias_norm,
        script,
        weight,
        source: 'pipeline' as const,
        provenance: 'owner' as const,
      })),
    );
    await (fresh
      ? insert.onConflictDoNothing()
      : insert.onConflictDoUpdate({
          target,
          // A variant of the owner's name is the owner's, and as strong as its strongest reason.
          set: {
            weight: sql`GREATEST(${entity_aliases.weight}, excluded.weight)`,
            provenance: 'owner',
            expires_at: null,
          },
          setWhere: changeablePipelineRow(now),
        }));
  }

  const kept = new Set([...names.keys(), ...variants.keys()]);
  const oldNames = [...new Set(replaced.map(normOf))].filter(
    (norm) => norm !== '' && !kept.has(norm),
  );
  const oldVariants = [
    ...variantsOf(aliased.entity_type, replaced, new Set(oldNames)).keys(),
  ].filter((norm) => !kept.has(norm));
  const end = new Date(now.getTime() + RENAMED_ALIAS_DAYS * DAY_MS);
  const ofEntity = and(
    eq(entity_aliases.tenant_id, key.tenant_id),
    eq(entity_aliases.entity_type, key.entity_type),
    eq(entity_aliases.entity_id, key.entity_id),
    isNull(entity_aliases.expires_at),
  );
  if (oldNames.length > 0) {
    await tx
      .update(entity_aliases)
      .set({ expires_at: end })
      .where(and(ofEntity, inArray(entity_aliases.alias_norm, oldNames)));
  }
  // The variants of an old name go with it; a row of the owner with the same text stays.
  if (oldVariants.length > 0) {
    await tx
      .update(entity_aliases)
      .set({ expires_at: end })
      .where(
        and(
          ofEntity,
          eq(entity_aliases.source, 'pipeline'),
          inArray(entity_aliases.alias_norm, oldVariants),
        ),
      );
  }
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
    if (before !== null && aliased.workspace === 'column' && Object.hasOwn(after, 'workspace_id')) {
      await moveAliases(tx, aliased.entity_type, id, after['workspace_id'], options);
    }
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

type EntityType = typeof entity_aliases.$inferSelect.entity_type;

/**
 * A deleted entity routes no more by its names: every alias without an end ends now, the moment of the delete, which a
 * restore looks for. An alias that has an end already, such as an old name in its 90 days, keeps it, so that a restore
 * cannot make it permanent; until then it names a deleted entity, which routing skips. The retention purges them (02
 * §9.4) unless the entity comes back first.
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
    .where(
      and(
        eq(entity_aliases.tenant_id, tenantId),
        eq(entity_aliases.entity_type, entityType),
        eq(entity_aliases.entity_id, entityId),
        isNull(entity_aliases.expires_at),
      ),
    );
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

/** A project moved to another workspace (`project.move`): its aliases go with it. */
async function moveAliases(
  tx: Transaction,
  entityType: EntityType,
  entityId: string,
  workspaceId: unknown,
  { tenantId }: AliasOptions,
): Promise<void> {
  if (typeof workspaceId !== 'string') return;
  await tx
    .update(entity_aliases)
    .set({ workspace_id: workspaceId })
    .where(
      and(
        eq(entity_aliases.tenant_id, tenantId),
        eq(entity_aliases.entity_type, entityType),
        eq(entity_aliases.entity_id, entityId),
      ),
    );
}

/** An alias that the pipeline learned from a capture, such as a mention merged into a person (F2.6 Behavior 3). */
export interface LearnedAlias {
  entityType: EntityType;
  entityId: string;
  /** The workspace it was learned in, or null for a tenant-wide one. */
  workspaceId: string | null;
  alias: string;
  weight: number;
  /** `aliasProvenanceOf` the capture's provenance: `external` when someone else's text taught it. */
  provenance: 'owner' | 'external';
}

/**
 * Writes an alias that the pipeline learned (`source='pipeline'`, 02 §2.6), with the provenance of the text it was
 * learned from: an `external` one waits for `alias.confirm` before keyterms, context packs and routing use it (F2.6
 * Behavior 5). Learned again, it keeps its strongest weight, and the owner's own words make it `owner` for good; it
 * never becomes `external` again, never replaces a row of the owner or of a correction, and one that the owner removed
 * stays removed. Returns false when there is nothing to write: an empty key, or a person who is gone.
 *
 * A person's alias holds the person's row (`FOR KEY SHARE`) until the commit, as every writer of a person's aliases
 * must: `person.erase` locks that row while it deletes them (erasure.ts), so a name learned meanwhile waits for the
 * erasure and then finds no person, instead of outliving them.
 */
export async function learnAlias(
  tx: Transaction,
  { entityType, entityId, workspaceId, alias, weight, provenance }: LearnedAlias,
  { tenantId, now, newId }: AliasOptions,
): Promise<boolean> {
  const text = alias.trim();
  const alias_norm = aliasNormOf(entityType, text);
  if (alias_norm === '') return false;
  if (entityType === 'person') {
    const [person] = await tx
      .select({ id: people.id })
      .from(people)
      .where(
        and(eq(people.tenant_id, tenantId), eq(people.id, entityId), isNull(people.deleted_at)),
      )
      .for('key share');
    // A deleted person, such as one merged into another, learns no name: it would route to nobody (F4.4).
    if (!person) return false;
  }
  await tx
    .insert(entity_aliases)
    .values({
      id: newId(),
      tenant_id: tenantId,
      workspace_id: workspaceId,
      entity_type: entityType,
      entity_id: entityId,
      alias: text,
      alias_norm,
      script: detectScript(text),
      weight,
      source: 'pipeline',
      provenance,
    })
    .onConflictDoUpdate({
      target: [
        entity_aliases.tenant_id,
        entity_aliases.entity_type,
        entity_aliases.entity_id,
        entity_aliases.alias_norm,
      ],
      set: {
        weight: sql`GREATEST(${entity_aliases.weight}, excluded.weight)`,
        provenance: sql`CASE WHEN excluded.provenance = 'owner' THEN excluded.provenance ELSE ${entity_aliases.provenance} END`,
        expires_at: null,
      },
      setWhere: changeablePipelineRow(now),
    });
  return true;
}

/**
 * The provenance gate of F2.6 Behavior 5 in SQL (`isTrustedAlias` of core): the aliases that keyterms, context packs and
 * routing may use. An `external` pipeline alias counts once the owner confirmed it.
 */
export const trustedAlias = (): SQL =>
  or(
    ne(entity_aliases.source, 'pipeline'),
    eq(entity_aliases.provenance, 'owner'),
    isNotNull(entity_aliases.confirmed_at),
  ) as SQL;
