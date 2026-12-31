// SPDX-License-Identifier: AGPL-3.0-only
// Credentials of integrations in `tenant_secrets`. They are not changed by commands: the history would keep them.
import { and, asc, eq, gt, inArray, ne } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { assertUuid, type Transaction } from '../database.js';
import { tenant_secrets } from '../schema/index.js';
import { type Keyring, type Sealed, SecretError } from './keyring.js';

type SecretRow = typeof tenant_secrets.$inferSelect;

const contextOf = ({ id, tenant_id, kind }: Pick<SecretRow, 'id' | 'tenant_id' | 'kind'>) =>
  // Postgres returns ids in lower case, whatever was written.
  `tenant_secrets/${tenant_id.toLowerCase()}/${id.toLowerCase()}/${kind}`;

export interface NewSecret {
  id: string;
  tenant_id: string;
  /** Such as `openrouter_key`. */
  kind: string;
  value: string;
}

export async function addSecret(tx: Transaction, keys: Keyring, secret: NewSecret): Promise<void> {
  const { value, ...row } = secret;
  // Postgres also accepts other forms, but the secret would not open again.
  assertUuid('id', row.id);
  assertUuid('tenant_id', row.tenant_id);
  await tx.insert(tenant_secrets).values({ ...row, ...keys.seal(value, contextOf(row)) });
}

/** Undefined: no such secret in this tenant. */
export async function readSecret(
  tx: Transaction,
  keys: Keyring,
  id: string,
): Promise<string | undefined> {
  const [row] = await tx.select().from(tenant_secrets).where(eq(tenant_secrets.id, id));
  return row && keys.open(row, contextOf(row));
}

/** Returns false when the tenant has no such secret. */
export async function replaceSecret(
  tx: Transaction,
  keys: Keyring,
  { id, value, now }: { id: string; value: string; now: Date },
): Promise<boolean> {
  const [row] = await tx
    .select()
    .from(tenant_secrets)
    .where(eq(tenant_secrets.id, id))
    .for('update');
  if (!row) return false;
  await tx
    .update(tenant_secrets)
    .set({ ...keys.seal(value, contextOf(row)), rotated_at: now })
    .where(eq(tenant_secrets.id, id));
  return true;
}

/** What may be shown of a secret: that it exists, and when it was set. Never its value, nor any piece of it. */
export interface SecretInfo {
  id: string;
  kind: string;
  created_at: Date;
  rotated_at: Date | null;
}

/** The secrets of these kinds in the tenant, oldest first, without their values. */
export async function listSecrets(
  tx: Transaction,
  kinds: readonly string[],
): Promise<SecretInfo[]> {
  if (kinds.length === 0) return [];
  return tx
    .select({
      id: tenant_secrets.id,
      kind: tenant_secrets.kind,
      created_at: tenant_secrets.created_at,
      rotated_at: tenant_secrets.rotated_at,
    })
    .from(tenant_secrets)
    .where(inArray(tenant_secrets.kind, [...kinds]))
    .orderBy(asc(tenant_secrets.created_at), asc(tenant_secrets.id));
}

/** Returns false when the tenant has no such secret. */
export async function deleteSecret(tx: Transaction, id: string): Promise<boolean> {
  const deleted = await tx
    .delete(tenant_secrets)
    .where(eq(tenant_secrets.id, id))
    .returning({ id: tenant_secrets.id });
  return deleted.length > 0;
}

export interface Rotation {
  /** The version that every row has now. */
  version: number;
  rewrapped: number;
  /** Rows that were opened with the current master key. */
  verified: number;
}

/**
 * Protects every secret of every tenant with the current master key, then opens each one to prove it. Safe to repeat
 * and to stop halfway. Connect as `dawwen_owner`: no other role sees all tenants.
 */
export async function rotateMasterKey(connectionString: string, keys: Keyring): Promise<Rotation> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const db = drizzle(client);
    const outdated = await db
      .select({ id: tenant_secrets.id })
      .from(tenant_secrets)
      .where(ne(tenant_secrets.key_version, keys.current));
    let rewrapped = 0;
    for (const { id } of outdated) {
      rewrapped += await db.transaction(async (tx) => {
        // Locked, so a value that is replaced at the same moment keeps its own data key.
        const [row] = await tx
          .select()
          .from(tenant_secrets)
          .where(and(eq(tenant_secrets.id, id), ne(tenant_secrets.key_version, keys.current)))
          .for('update');
        if (!row) return 0;
        await tx
          .update(tenant_secrets)
          .set(inRow(row, () => keys.rewrap(row, contextOf(row))))
          .where(eq(tenant_secrets.id, id));
        return 1;
      });
    }

    let verified = 0;
    let last: string | undefined;
    for (;;) {
      const rows = await db
        .select()
        .from(tenant_secrets)
        .where(last === undefined ? undefined : gt(tenant_secrets.id, last))
        .orderBy(asc(tenant_secrets.id))
        .limit(100);
      for (const row of rows) {
        inRow(row, () => keys.open(row, contextOf(row)));
        if (row.key_version !== keys.current) {
          throw new SecretError(
            `Secret ${row.id} was written with version ${row.key_version} meanwhile: restart the services, then repeat`,
          );
        }
      }
      verified += rows.length;
      last = rows.at(-1)?.id;
      if (last === undefined) return { version: keys.current, rewrapped, verified };
    }
  } finally {
    await client.end();
  }
}

/** Says which row failed. */
function inRow<T>({ id }: Sealed & { id: string }, work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw error instanceof SecretError ? new SecretError(`Secret ${id}: ${error.message}`) : error;
  }
}
