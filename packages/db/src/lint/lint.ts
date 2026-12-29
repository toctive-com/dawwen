// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm db:lint`: checks a migrated database against the rules of tenant isolation (02-architecture §2.1.1, §9.2).
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import pg, { type ClientBase } from 'pg';
import { accessOf, TABLE_ACCESS } from '../access.js';
import { type TableEntry, TABLES as REGISTRY } from '../registry.js';
import { PUBLICATION, REPLICATION_POLICY, REPLICATION_ROLE, syncedTables } from '../replication.js';
import {
  REPORTING_OWNER,
  REPORTING_ROLE,
  REPORTING_SCHEMA,
  REPORTING_VIEWS,
} from '../reporting.js';
import { JOBS_READABLE } from '../schema/policies.js';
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
  kind: string;
  /** `security_barrier` and the other options of a view. */
  options: string[] | null;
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
    EXISTS (SELECT FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL) AS column_grants,
    c.relkind AS kind, c.reloptions AS options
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

/** The only tables whose rows of the system tenant every tenant may read: reference data (§2.1). */
const SHARED = Object.entries<TableEntry>(REGISTRY)
  .filter(([, entry]) => entry.rls === 'system_readable')
  .map(([name]) => name);

/** `system_readable`, as pg_get_expr writes it. */
const OF_SYSTEM = `(tenant_id = '${SYSTEM_TENANT_ID}'::uuid)`;

const SYNCED = syncedTables().map(({ name }) => name);

/** Functions that find the tenant of a key before any tenant scope exists (§2.1.1), with the roles that may call them. */
const ROUTING_LOOKUPS: Record<string, string> = {
  'resolve_refresh(bytea)': '{dawwen_auth}',
  'resolve_capture_credential(bytea)': '{dawwen_auth}',
};

const RUNTIME_ROLES = `('dawwen_app', 'dawwen_auth', 'dawwen_ops', 'dawwen_routing', '${REPLICATION_ROLE}', '${REPORTING_ROLE}')`;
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
  // Such a function runs with the rights of its owner, so only the routing lookups of §2.1.1 may, each with its callers.
  `SELECT p.oid::regprocedure || ': SECURITY DEFINER is not allowed' AS problem FROM pg_proc p
    WHERE p.prosecdef AND p.pronamespace <> 'pg_catalog'::regnamespace
      AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
      AND p.oid::regprocedure::text NOT IN (${Object.keys(ROUTING_LOOKUPS)
        .map((name) => `'${name}'`)
        .join(', ')})`,
  `SELECT p.oid::regprocedure || ': wrong callers or settings for a routing lookup' AS problem FROM pg_proc p
    WHERE p.oid::regprocedure::text IN (${Object.keys(ROUTING_LOOKUPS)
      .map((name) => `'${name}'`)
      .join(', ')})
      AND (NOT p.prosecdef OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']
        OR ARRAY(SELECT CASE g.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(g.grantee)::text END
          FROM aclexplode(p.proacl) g WHERE g.grantee <> p.proowner ORDER BY 1)
          <> ('${JSON.stringify(ROUTING_LOOKUPS)}'::jsonb ->> (p.oid::regprocedure::text))::text[])`,
  // Dashboards read the views of the schema reporting and nothing else (02 §9.2, 06-quality §8.1).
  `SELECT c.oid::regclass || ': ${REPORTING_ROLE} has rights on it' AS problem
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname <> '${REPORTING_SCHEMA}' AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
      AND has_table_privilege('${REPORTING_ROLE}', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')`,
  // The owner of the views bypasses row-level security: only dawwen_owner may become it, without its rights.
  `SELECT member::regrole || ': is a member of ' || roleid::regrole AS problem FROM pg_auth_members
    WHERE (member = '${REPORTING_OWNER}'::regrole)
      OR (roleid = '${REPORTING_OWNER}'::regrole
        AND (member <> 'dawwen_owner'::regrole OR inherit_option OR admin_option))`,
  `SELECT '${REPORTING_OWNER}: can create objects in the schema ' || n.nspname AS problem FROM pg_namespace n
    WHERE has_schema_privilege('${REPORTING_OWNER}', n.oid, 'CREATE')`,
  // Devices would miss changes, or whole columns and rows.
  `SELECT 'the publication ' || pubname || ' does not send every change of its tables' AS problem
    FROM pg_publication p WHERE pubname = '${PUBLICATION}' AND (
      pg_get_userbyid(pubowner) <> 'dawwen_owner' OR puballtables
      OR NOT (pubinsert AND pubupdate AND pubdelete AND pubtruncate)
      OR EXISTS (SELECT FROM pg_publication_namespace WHERE pnpubid = p.oid)
      OR EXISTS (SELECT FROM pg_publication_rel
        WHERE prpubid = p.oid AND (prqual IS NOT NULL OR prattrs IS NOT NULL)))`,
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
    (table.schema === REPORTING_SCHEMA
      ? lintReport(table)
      : table.schema in EXEMPT_SCHEMAS
        ? lintExempt(table)
        : lintTable(table)
    ).map((problem) => `${table.schema}.${table.name}: ${problem}`),
  );
  for (const name of Object.keys(TABLE_ACCESS)) {
    if (!rows.some((table) => table.schema === 'public' && table.name === name)) {
      problems.push(`public.${name}: in TABLE_ACCESS but not in the database`);
    }
  }
  for (const name of Object.keys(REPORTING_VIEWS)) {
    if (!rows.some((table) => table.schema === REPORTING_SCHEMA && table.name === name)) {
      problems.push(`${REPORTING_SCHEMA}.${name}: in REPORTING_VIEWS but not in the database`);
    }
  }

  for (const rule of RULES) {
    const { rows: found } = await client.query<{ problem: string }>(rule);
    problems.push(...found.map(({ problem }) => problem));
  }
  const { rows: published } = await client.query<{ name: string }>(
    `SELECT schemaname || '.' || tablename AS name FROM pg_publication_tables WHERE pubname = $1`,
    [PUBLICATION],
  );
  const expected = SYNCED.map((name) => `public.${name}`);
  const actual = published.map(({ name }) => name);
  problems.push(
    ...expected
      .filter((name) => !actual.includes(name))
      .map((name) => `${name}: for devices but not in the publication`),
    ...actual
      .filter((name) => !expected.includes(name))
      .map((name) => `${name}: in the publication but not for devices`),
  );
  return problems;
}

/** A schema without tenants must not become a way around the policies. */
function lintExempt({ owner, grants }: Table): string[] {
  return [
    ...(owner === 'dawwen_owner' ? [] : [`owned by ${owner}, not by dawwen_owner`]),
    ...grants.filter((grant) => grant.startsWith('PUBLIC')).map((grant) => `right for ${grant}`),
  ];
}

/** A view of dashboards: read across tenants by its owner, so it must be one of reporting.ts, as reporting.ts makes it. */
function lintReport({ name, owner, grants, kind, options, column_grants }: Table): string[] {
  if (!Object.hasOwn(REPORTING_VIEWS, name)) return ['not in REPORTING_VIEWS'];
  return [
    ...(kind === 'v' ? [] : ['is not a view']),
    ...(owner === REPORTING_OWNER ? [] : [`owned by ${owner}, not by ${REPORTING_OWNER}`]),
    ...(options?.includes('security_barrier=true') ? [] : ['is not a security_barrier view']),
    ...grants
      .filter((grant) => grant !== `${REPORTING_ROLE}: SELECT`)
      .map((grant) => `right that reporting.ts does not give: ${grant}`),
    ...(grants.includes(`${REPORTING_ROLE}: SELECT`)
      ? []
      : [`missing right: ${REPORTING_ROLE}: SELECT`]),
    ...(column_grants ? ['rights on single columns'] : []),
  ];
}

function lintTable(table: Table): string[] {
  const known = table.schema === 'public' && Object.hasOwn(TABLE_ACCESS, table.name);
  if (!known) return ['not in TABLE_ACCESS and not exempt'];

  const problems: string[] = [];
  if (table.owner !== 'dawwen_owner') problems.push(`owned by ${table.owner}, not by dawwen_owner`);
  if (!table.tenant_column) problems.push('no tenant_id that is NOT NULL');
  if (!table.rls) problems.push('row-level security is off');
  if (!table.policies.some(({ name }) => name === 'tenant')) problems.push('no policy "tenant"');
  if (SHARED.includes(table.name) && !table.policies.some(({ name }) => name === 'system_write')) {
    problems.push('reference data without the policy "system_write"');
  }
  if (
    SYNCED.includes(table.name) &&
    !table.policies.some(({ name }) => name === REPLICATION_POLICY)
  ) {
    problems.push('for devices, but PowerSync cannot read its rows');
  }
  for (const policy of table.policies) {
    if (!isAllowed(table.name, policy)) {
      problems.push(`policy "${policy.name}" is not one of schema/policies.ts`);
    }
  }
  problems.push(...table.loose_keys.map((key) => `foreign key ${key} does not include the tenant`));

  const expected = accessOf(table.name).flatMap(([role, rights]) =>
    rights.map((right) => `${role}: ${right}`),
  );
  for (const grant of table.grants) {
    if (!expected.includes(grant)) problems.push(`right that is not in TABLE_ACCESS: ${grant}`);
  }
  for (const grant of expected) {
    if (!table.grants.includes(grant)) problems.push(`missing right: ${grant}`);
  }
  // `system_write` lets every row through for deleting (`USING (true)`): only the missing right keeps the application
  // from deleting a row of the system tenant.
  if (SHARED.includes(table.name) && table.grants.includes('dawwen_app: DELETE')) {
    problems.push('reference data that the application may delete');
  }
  if (table.column_grants) problems.push('rights on single columns are not in TABLE_ACCESS');
  return problems;
}

function isAllowed(table: string, policy: Policy): boolean {
  const { name, permissive, command, roles, using, check } = policy;
  // The only restrictive one: the application writes no row of the system tenant, whatever its scope.
  if (name === 'system_write') {
    return (
      !permissive &&
      command === '*' &&
      roles.join() === 'dawwen_app' &&
      SHARED.includes(table) &&
      using === 'true' &&
      check === `(NOT ${OF_SYSTEM})`
    );
  }
  if (!permissive || using === null) return false;
  if (name === 'lookup') {
    return command === 'r' && roles.join() === 'dawwen_auth' && using === LOOKUPS[table];
  }
  if (name === 'jobs') {
    return (
      command === 'r' &&
      roles.join() === 'dawwen_ops' &&
      JOBS_READABLE.includes(table) &&
      using === 'true'
    );
  }
  if (name === 'system') {
    return (
      command === 'r' &&
      roles.join() === 'dawwen_app' &&
      SHARED.includes(table) &&
      using === OF_SYSTEM
    );
  }
  if (name === REPLICATION_POLICY) {
    return (
      command === 'r' &&
      roles.join() === REPLICATION_ROLE &&
      SYNCED.includes(table) &&
      using === 'true'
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
