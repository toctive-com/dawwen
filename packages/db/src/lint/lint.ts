// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm db:lint`: checks a migrated database against the rules of tenant isolation (02-architecture §2.1.1, §9.2).
import pg, { type ClientBase } from 'pg';
import { TABLE_ACCESS } from '../access.js';
import { EXEMPT_SCHEMAS } from './exemptions.js';

interface Table {
  schema: string;
  name: string;
  owner: string;
  rls: boolean;
  tenant_column: boolean;
  /** "policy: expression", for reading and for writing. */
  policies: string[];
  /** Foreign keys to tables with a tenant whose columns do not start with the tenant. */
  loose_keys: string[];
  /** "role: RIGHT", without the owner. */
  grants: string[];
  column_grants: boolean;
}

const TABLES = `
  SELECT n.nspname AS schema, c.relname AS name, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS rls,
    EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnotnull AND NOT a.attisdropped
      AND a.attname = CASE c.relname WHEN 'tenants' THEN 'id' ELSE 'tenant_id' END) AS tenant_column,
    ARRAY(SELECT p.polname || ': ' || e.expression FROM pg_policy p, LATERAL (VALUES
      (pg_get_expr(p.polqual, p.polrelid)), (pg_get_expr(p.polwithcheck, p.polrelid))) e (expression)
      WHERE p.polrelid = c.oid AND e.expression IS NOT NULL) AS policies,
    ARRAY(SELECT k.conname::text FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f'
      AND k.confrelid <> to_regclass('public.tenants') AND NOT EXISTS (
        SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum = k.conkey[1] AND a.attname = 'tenant_id'
      )) AS loose_keys,
    ARRAY(SELECT CASE g.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(g.grantee) END || ': ' || g.privilege_type
      FROM aclexplode(c.relacl) g WHERE g.grantee <> c.relowner) AS grants,
    EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL) AS column_grants
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
    AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  ORDER BY 1, 2`;

/** Returns one line per violation. Connect as `dawwen_owner`. */
export async function lintDatabase(connectionString: string): Promise<string[]> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    return await findProblems(client);
  } finally {
    await client.end();
  }
}

export async function findProblems(client: ClientBase): Promise<string[]> {
  const { rows } = await client.query<Table>(TABLES);
  const problems = rows
    .filter(({ schema }) => !(schema in EXEMPT_SCHEMAS))
    .flatMap((table) =>
      lintTable(table).map((problem) => `${table.schema}.${table.name}: ${problem}`),
    );
  for (const name of Object.keys(TABLE_ACCESS)) {
    if (!rows.some((table) => table.schema === 'public' && table.name === name)) {
      problems.push(`public.${name}: in TABLE_ACCESS but not in the database`);
    }
  }

  const { rows: roles } = await client.query<{ name: string }>(
    `SELECT rolname AS name FROM pg_roles WHERE (rolbypassrls OR rolsuper)
      AND rolname IN ('dawwen_owner', 'dawwen_app', 'dawwen_auth', 'dawwen_ops', 'dawwen_routing')`,
  );
  problems.push(...roles.map(({ name }) => `${name}: can bypass row-level security`));

  // Such a function runs with the rights of its owner. The first allowed ones are the lookups of T0.4-04.
  const { rows: functions } = await client.query<{ name: string }>(
    `SELECT p.oid::regprocedure::text AS name FROM pg_proc p
      WHERE p.prosecdef AND p.pronamespace = 'public'::regnamespace
        AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
  );
  return [...problems, ...functions.map(({ name }) => `${name}: SECURITY DEFINER is not allowed`)];
}

function lintTable(table: Table): string[] {
  const access = table.schema === 'public' ? TABLE_ACCESS[table.name] : undefined;
  if (!access) return ['not in TABLE_ACCESS and not exempt'];

  const problems: string[] = [];
  if (table.owner !== 'dawwen_owner') problems.push(`owned by ${table.owner}, not by dawwen_owner`);
  if (!table.tenant_column) problems.push('no tenant_id that is NOT NULL');
  if (!table.rls) problems.push('row-level security is off');
  if (!table.policies.some((policy) => policy.startsWith('tenant: '))) {
    problems.push('no policy "tenant"');
  }
  for (const policy of table.policies) {
    const setting = policy.startsWith('lookup: ') ? 'app.lookup_key' : 'app.tenant_id';
    if (!policy.includes(`current_setting('${setting}'`)) {
      problems.push(`policy does not check ${setting}: ${policy}`);
    }
  }
  problems.push(...table.loose_keys.map((key) => `foreign key ${key} does not include the tenant`));

  const expected = Object.entries(access).flatMap(([role, rights]) =>
    rights.map((right) => `${role}: ${right}`),
  );
  for (const grant of table.grants) {
    if (!expected.includes(grant)) problems.push(`right that is not in TABLE_ACCESS: ${grant}`);
  }
  for (const grant of expected) {
    if (!table.grants.includes(grant)) problems.push(`missing right: ${grant}`);
  }
  if (table.column_grants) problems.push('rights on single columns are not in TABLE_ACCESS');
  return problems;
}
