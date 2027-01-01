// SPDX-License-Identifier: AGPL-3.0-only
// Row-level security (02-architecture §9.2). The scope of a transaction is set in ../database.ts.
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { sql, type SQL } from 'drizzle-orm';
import { type AnyPgColumn, pgPolicy, pgRole } from 'drizzle-orm/pg-core';

// Created with the database server, not by migrations.
const app = pgRole('dawwen_app').existing();
const auth = pgRole('dawwen_auth').existing();
const ops = pgRole('dawwen_ops').existing();

const tenantOnly = (condition: SQL) =>
  pgPolicy('tenant', { for: 'all', to: [app, auth, ops], using: condition, withCheck: condition });

/** Only rows of the current tenant. A query without a tenant fails, so a mistake does not look like "no data". */
export const tenantPolicy = (tenant: AnyPgColumn) =>
  tenantOnly(sql`${tenant} = current_setting('app.tenant_id')::uuid`);

/**
 * The only tables whose rows of every tenant `dawwen_ops` may read: a job that works on every tenant has to know them,
 * the search sweep has to know which tenants have marks and which it served longest ago, and `scheduler.tick` which
 * tenants have runs due (02-architecture §7.2). None holds text that a user wrote.
 */
export const JOBS_READABLE: readonly string[] = [
  'tenants',
  'search_dirty',
  'search_sweeps',
  'scheduled_runs',
];

/** For the tables of `JOBS_READABLE` only; `db:lint` refuses it elsewhere. */
export const jobsPolicy = () => pgPolicy('jobs', { for: 'select', to: ops, using: sql`true` });

/**
 * For reference data that all tenants share: its rows belong to the system tenant, and the application may read them
 * besides its own. Only `dawwen_ops` writes them, in the scope of the system tenant. `system_write` holds that also
 * where the application may write the table, for the rows of its own tenant: whatever its scope, no row it adds or
 * changes belongs to the system tenant. Deleting is never needed, because the application has no right to delete
 * reference data.
 */
export const systemReadablePolicies = (tenant: AnyPgColumn) => {
  const system = sql`${tenant} = '${sql.raw(SYSTEM_TENANT_ID)}'::uuid`;
  return [
    tenantPolicy(tenant),
    pgPolicy('system', { for: 'select', to: app, using: system }),
    pgPolicy('system_write', {
      as: 'restrictive',
      for: 'all',
      to: app,
      using: sql`true`,
      withCheck: sql`NOT (${system})`,
    }),
  ];
};

/**
 * For tables that sign-in reads before the tenant is known. `dawwen_auth` may also see the row whose key equals the
 * value it looks for, so it cannot list the rows of all tenants.
 */
export const authPolicies = (
  tenant: AnyPgColumn,
  key: AnyPgColumn,
  type: 'text' | 'citext' | 'hex',
) => {
  const value = sql`current_setting('app.lookup_key', true)`;
  const typed = { text: value, citext: sql`${value}::citext`, hex: sql`decode(${value}, 'hex')` };
  return [
    tenantOnly(sql`${tenant} = nullif(current_setting('app.tenant_id', true), '')::uuid`),
    pgPolicy('lookup', {
      for: 'select',
      to: auth,
      using: sql`${key} = ${typed[type]}`,
    }),
  ];
};
