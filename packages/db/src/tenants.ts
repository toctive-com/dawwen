// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic tenants hold only made-up data: the sample data, demos, probes and recorded fixtures (02-architecture §2.2,
// 06-quality §2.2 and §2.7.1). Their spend never mixes with that of real tenants.
import { type SpendScope, SYSTEM_TENANT_ID } from '@dawwen/core';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Database } from './database.js';
import { tenants } from './schema/index.js';

/**
 * Whether the spend of a tenant counts in a scope. `ai` and `whatsapp` are the caps of real tenants, so the usage of a
 * synthetic tenant never appears in them; `ops` is the cap of the synthetic tenants alone.
 */
export const countsIn = (scope: SpendScope, synthetic: boolean): boolean =>
  synthetic === (scope === 'ops');

/**
 * The tenants that a rollup, a budget check or a dashboard of `scope` reads, never the system tenant. Every job that
 * adds up usage or costs over tenants starts here. Connect as `dawwen_ops`.
 */
export async function spendTenants(db: Database, scope: SpendScope): Promise<string[]> {
  const rows = await db.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
    tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(and(ne(tenants.id, SYSTEM_TENANT_ID), eq(tenants.synthetic, scope === 'ops')))
      .orderBy(asc(tenants.id)),
  );
  return rows.map(({ id }) => id);
}

/** A tenant that is not synthetic, or does not exist, where only made-up data may be read. */
export class SyntheticTenantError extends Error {
  override name = 'SyntheticTenantError';

  constructor(readonly tenantIds: readonly string[]) {
    super(`Not synthetic tenants: ${tenantIds.join(', ')}. Only made-up data may be read here.`);
  }
}

/**
 * Throws `SyntheticTenantError` unless every tenant exists and is synthetic. `fixtures:record` calls it before it reads
 * anything (06-quality §2.2). Each tenant is read in its own scope, so `dawwen_app` can run it too.
 */
export async function assertSyntheticTenants(
  db: Database,
  tenantIds: readonly string[],
): Promise<void> {
  if (tenantIds.length === 0) throw new TypeError('No tenant to check');
  const refused: string[] = [];
  for (const tenantId of new Set(tenantIds)) {
    const [row] = await db.withTenant({ tenantId }, (tx) =>
      tx.select({ synthetic: tenants.synthetic }).from(tenants).where(eq(tenants.id, tenantId)),
    );
    if (!row?.synthetic) refused.push(tenantId);
  }
  if (refused.length > 0) throw new SyntheticTenantError(refused);
}
