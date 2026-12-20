// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm db:lint`: checks a migrated database against the rules of tenant isolation (02-architecture §2.1.1, §9.2).
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import pg, { type ClientBase } from 'pg';
import { TABLE_ACCESS } from '../access.js';
import { EXEMPT_SCHEMAS } from './exemptions.js';

interface Policy {
  name: string;
  permissive: boolean;
  command: string;
  roles: string[];
  using: string | null;
  check: string | null;
}

interface Table {
  schema: string;
  name: string;
  owner: string;
  rls: boolean;
  tenant_column: boolean;
  policies: Policy[];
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
    ARRAY(SELECT json_build_object('name', p.polname, 'permissive', p.polpermissive, 'command', p.polcmd,
      'roles', ARRAY(SELECT pg_get_userbyid(r)::text FROM unnest(p.polroles) r ORDER BY 1),
      'using', pg_get_expr(p.polqual, p.polrelid), 'check', pg_get_expr(p.polwithcheck, p.polrelid))
      FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
    ARRAY(SELECT k.conname::text FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f'
      AND k.confrelid <> to_regclass('public.tenants') AND NOT EXISTS (
        SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum = k.conkey[1] AND a.attname = 'tenant_id'
      )) AS loose_keys,
    ARRAY(SELECT CASE g.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(g.grantee) END || ': ' || g.privilege_type
        || CASE WHEN g.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END
      FROM aclexplode(c.relacl) g WHERE g.grantee <> c.relowner) AS grants,
    EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL) AS column_grants
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
    AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  ORDER BY 1, 2`;

// How Postgres prints the conditions of ../schema/policies.ts. Both forms refuse other tenants; the second one, for
// tables that sign-in reads, returns nothing without a tenant instead of failing.
const tenantConditions = (column: string) => [
  `(${column} = (current_setting('app.tenant_id'::text))::uuid)`,
  `(${column} = (NULLIF(current_setting('app.tenant_id'::text, true), ''::text))::uuid)`,
];
const KEY = `current_setting('app.lookup_key'::text, true)`;
/** The only tables that `dawwen_auth` may search before the tenant is known. */
const LOOKUPS: Record<string, string> = {
  users: `(email = (${KEY})::citext)`,
  auth_passkeys: `(credential_id = decode(${KEY}, 'hex'::text))`,
  auth_identities: `(provider_subject = ${KEY})`,
  auth_verifications: `(token_hash = decode(${KEY}, 'hex'::text))`,
};

/** The only tables whose rows of the system tenant every tenant may read. */
const SHARED = ['ai_model_catalog'];

const RUNTIME_ROLES = `('dawwen_app', 'dawwen_auth', 'dawwen_ops', 'dawwen_routing')`;
/** Each query returns the violations of one rule. */
const RULES = [
  `SELECT rolname || ': can bypass row-level security' AS problem FROM pg_roles
    WHERE (rolbypassrls OR rolsuper) AND (rolname = 'dawwen_owner' OR rolname IN ${RUNTIME_ROLES})`,
  `SELECT member::regrole || ': is a member of ' || roleid::regrole AS problem FROM pg_auth_members
    WHERE pg_get_userbyid(member) IN ${RUNTIME_ROLES}`,
  `SELECT r.rolname || ': can create objects in the schema ' || n.nspname AS problem
    FROM pg_roles r, pg_namespace n
    WHERE r.rolname IN ${RUNTIME_ROLES} AND has_schema_privilege(r.oid, n.oid, 'CREATE')`,
  `SELECT 'default privileges of ' || defaclrole::regrole || ' give rights to new objects' AS problem
    FROM pg_default_acl`,
  // Such a function runs with the rights of its owner. The first allowed ones are the lookups of T0.4-04.
  `SELECT p.oid::regprocedure || ': SECURITY DEFINER is not allowed' AS problem FROM pg_proc p
    WHERE p.prosecdef AND p.pronamespace <> 'pg_catalog'::regnamespace
      AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`,
];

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
  const problems = rows.flatMap((table) =>
    (table.schema in EXEMPT_SCHEMAS ? lintExempt(table) : lintTable(table)).map(
      (problem) => `${table.schema}.${table.name}: ${problem}`,
    ),
  );
  for (const name of Object.keys(TABLE_ACCESS)) {
    if (!rows.some((table) => table.schema === 'public' && table.name === name)) {
      problems.push(`public.${name}: in TABLE_ACCESS but not in the database`);
    }
  }

  for (const rule of RULES) {
    const { rows: found } = await client.query<{ problem: string }>(rule);
    problems.push(...found.map(({ problem }) => problem));
  }
  return problems;
}

/** A schema without tenants must not become a way around the policies. */
function lintExempt({ owner, grants }: Table): string[] {
  return [
    ...(owner === 'dawwen_owner' ? [] : [`owned by ${owner}, not by dawwen_owner`]),
    ...grants.filter((grant) => grant.startsWith('PUBLIC')).map((grant) => `right for ${grant}`),
  ];
}

function lintTable(table: Table): string[] {
  const access = table.schema === 'public' ? TABLE_ACCESS[table.name] : undefined;
  if (!access) return ['not in TABLE_ACCESS and not exempt'];

  const problems: string[] = [];
  if (table.owner !== 'dawwen_owner') problems.push(`owned by ${table.owner}, not by dawwen_owner`);
  if (!table.tenant_column) problems.push('no tenant_id that is NOT NULL');
  if (!table.rls) problems.push('row-level security is off');
  if (!table.policies.some(({ name }) => name === 'tenant')) problems.push('no policy "tenant"');
  for (const policy of table.policies) {
    if (!isAllowed(table.name, policy)) {
      problems.push(`policy "${policy.name}" is not one of schema/policies.ts`);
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

function isAllowed(table: string, policy: Policy): boolean {
  const { name, permissive, command, roles, using, check } = policy;
  if (!permissive || using === null) return false;
  if (name === 'lookup') {
    return command === 'r' && roles.join() === 'dawwen_auth' && using === LOOKUPS[table];
  }
  if (name === 'system') {
    return (
      command === 'r' &&
      roles.join() === 'dawwen_app' &&
      SHARED.includes(table) &&
      using === `(tenant_id = '${SYSTEM_TENANT_ID}'::uuid)`
    );
  }
  return (
    name === 'tenant' &&
    command === '*' &&
    roles.join() === 'dawwen_app,dawwen_auth,dawwen_ops' &&
    check === using &&
    tenantConditions(table === 'tenants' ? 'id' : 'tenant_id').includes(using)
  );
}
