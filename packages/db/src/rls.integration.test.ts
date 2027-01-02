// SPDX-License-Identifier: AGPL-3.0-only
// Row-level security per table (F0.4, T0.4-11; 02-architecture §2.1, §9.2). The tables, their columns and their foreign
// keys come from the migrated database, and one row per tenant is made from them, so a new table is covered by its
// migration alone. A table whose CHECK constraints the made-up values break fails below with the constraint's name: give
// it a few values in `OVERRIDES`.
import { createHash } from 'node:crypto';
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  type AuthDatabase,
  createAuthDatabase,
  createDatabase,
  type Database,
  DatabaseError,
} from './database.js';
import { migrate } from './migrate.js';
import { TABLES } from './registry.js';
import { JOBS_READABLE } from './schema/policies.js';

/** Two tenants; every test acts as A on the rows of B. */
const TENANTS = [uuidOf('rls tenant 1'), uuidOf('rls tenant 2'), SYSTEM_TENANT_ID] as const;
const [A, B] = TENANTS;
/** Tables whose system-tenant rows every tenant reads: they also get a row of the system tenant (n = 3). */
const SHARED = Object.entries(TABLES)
  .filter(([, entry]) => entry.rls === 'system_readable')
  .map(([name]) => name);
const DENIED = '42501';
/** No privilege; no tenant set (not a UUID); a lookup key that is not hex. */
const REFUSALS = [DENIED, '22P02', '22023'];

interface Column {
  name: string;
  /** `format_type`, for the cast of the value. */
  type: string;
  /** The type itself, or the element type of an array. */
  base: string;
  array: boolean;
  required: boolean;
  labels: string[] | null;
}

interface ForeignKey {
  parent: string;
  columns: string[];
  parentColumns: string[];
}

interface Shape {
  name: string;
  tenantColumn: 'id' | 'tenant_id';
  columns: Column[];
  foreignKeys: ForeignKey[];
  partition: boolean;
}

type Row = Record<string, string>;

/**
 * Values that the generic ones cannot guess, such as a JSON shape that a trigger checks. Keep it short: every entry is
 * a column that a new table copying it would also need. `n` is the tenant (1 or 2), `v` the variant of the row.
 */
const OVERRIDES: Record<string, (n: number, v: number) => Row> = {
  auth_verifications: () => ({ purpose: 'magic_link' }),
  auth_challenges: () => ({ ceremony: 'sign_in' }),
  workspaces: () => ({ created_by: '{"kind":"system"}' }),
  people: () => ({ created_by: '{"kind":"system"}' }),
  person_workspaces: () => ({ created_by: '{"kind":"system"}' }),
  // A workspace's alias names that workspace; a person's has no such rule.
  entity_aliases: () => ({ entity_type: 'person', weight: '1' }),
  // Who stored a fact; its CHECK needs a kind (§2.6).
  // A fact about a person names the person of its tenant (`memory_facts_person_fk`), the first row of `people`.
  memory_facts: (n) => ({
    created_by: '{"kind":"system"}',
    subject_id: uuidOf(`people-id-${n}-0`),
  }),
  action_groups: () => ({ actor: '{"kind":"system"}' }),
  // A handle is its kind's letter and a number from 1 (`agent_handles_handle_check`).
  agent_handles: (_n, v) => ({ handle: `I${v + 1}`, entity_kind: 'item' }),
  // A kind is a lowercase name, which the made-up text is not.
  notifications: () => ({ kind: 'reminder' }),
  // A reminder's run names its reminder.
  scheduled_runs: (n, v) => ({ rule_id: uuidOf(`scheduled run ${n} ${v}`) }),
  // The first kind, `reprocess`, names a stage, which is a lowercase name.
  capture_requests: () => ({ from_stage: 'stt' }),
  // A field is a lowercase name, and a snippet at most 200 characters.
  corrections: () => ({ field: 'workspace', context_snippet: 'snippet' }),
  ai_model_catalog: () => ({ model_id: 'test/model', capabilities: '{chat}' }),
  // Only the system tenant (n = 3) has curated rows, and only curated ones.
  calendar_overrides: (n) => ({
    source: n === 3 ? 'curated' : 'user',
    created_by: '{"kind":"system"}',
    hijri_year: '1448',
  }),
  // A made-up account has no secret, which only a disconnected one may lack.
  calendar_accounts: () => ({ status: 'disconnected' }),
  security_alerts: () => ({ events: '1', repeats: '0' }),
  // Failures and costs are part of the calls.
  ai_usage_rollups: () => ({
    calls: '2',
    failed: '0',
    cancelled: '0',
    estimated: '0',
    cost_unknown: '0',
  }),
};

/** The column of the `lookup` policy of each sign-in table (02-architecture §2.1.1) and how its key is written. */
const LOOKUP_KEYS: Record<string, { column: string; hex: boolean }> = {
  users: { column: 'email', hex: false },
  auth_passkeys: { column: 'credential_id', hex: true },
  auth_identities: { column: 'provider_subject', hex: false },
  auth_verifications: { column: 'token_hash', hex: true },
};

/**
 * The key of each routing lookup (§2.1.1) in a row of the tenant, made by `prepare` as the owner. A new `SECURITY
 * DEFINER` function fails the coverage test until it is added here.
 */
const ROUTING: Record<string, { prepare(owner: pg.Client, n: number): Promise<Buffer[]> }> = {
  'resolve_refresh(bytea)': {
    prepare: async (owner, n) => {
      const { rows } = await owner.query<{ hash: Buffer }>(
        'SELECT refresh_token_hash AS hash FROM auth_sessions WHERE tenant_id = $1',
        [TENANTS[n - 1]],
      );
      return [rows[0]?.hash ?? Buffer.alloc(0)];
    },
  },
  'resolve_capture_credential(bytea)': {
    prepare: async (owner, n) => {
      // The current credential and the one before a rotation, which still works for 24 hours.
      const [hash, previous] = ['current', 'previous'].map((which) =>
        createHash('sha256').update(`capture ${n} ${which}`).digest(),
      );
      const [user] = (
        await owner.query<{ id: string }>('SELECT id FROM users WHERE tenant_id = $1', [
          TENANTS[n - 1],
        ])
      ).rows;
      await owner.query(
        `INSERT INTO devices (id, tenant_id, user_id, platform, form_factor, locale, scope, capture_kind,
           credential_hash, credential_prev_hash)
         VALUES ($1, $2, $3, 'watchos', 'watch', 'ar', 'capture', 'watch', $4, $5)`,
        [uuidOf(`capture device ${n}`), TENANTS[n - 1], user?.id, hash, previous],
      );
      return [hash ?? Buffer.alloc(0), previous ?? Buffer.alloc(0)];
    },
  },
};

let postgres: TestPostgres;
let owner: pg.Client;
let roles: { name: string; db: Database }[];
let auth: AuthDatabase;
let shapes: Shape[];
/** The row of each table in each tenant, by table and tenant number. */
const rows = new Map<string, Row[]>();

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  owner = new pg.Client({ connectionString: urls.ownerUrl });
  await owner.connect();
  shapes = await readShapes(owner);
  const options = { max: 1, onError: () => undefined };
  auth = createAuthDatabase(urls.authUrl, options);
  roles = [
    { name: 'dawwen_app', db: createDatabase(urls.appUrl, options) },
    { name: 'dawwen_auth', db: auth },
    { name: 'dawwen_ops', db: createDatabase(urls.opsUrl, options) },
  ];
  for (const shape of order(shapes)) {
    if (shape.partition) continue;
    const made: Row[] = [];
    for (const n of SHARED.includes(shape.name) ? [1, 2, 3] : [1, 2]) {
      const row = rowOf(shape, n, 0);
      await insert(shape, row).catch((error: unknown) => {
        throw new Error(
          `${shape.name}: the made-up row breaks ${String((error as { constraint?: string }).constraint ?? error)}; add its values to OVERRIDES in rls.integration.test.ts`,
        );
      });
      made.push(row);
    }
    rows.set(shape.name, made);
  }
}, 120_000);

afterAll(async () => {
  await Promise.all(roles.map(({ db }) => db.close()));
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Every table of the schema `public`, as the database has it. */
async function readShapes(client: pg.Client): Promise<Shape[]> {
  const { rows: tables } = await client.query<{ name: string; partition: boolean }>(`
    SELECT c.relname AS name, c.relispartition AS partition FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`);
  const shapes: Shape[] = [];
  for (const { name, partition } of tables) {
    const { rows: columns } = await client.query<Column>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
         coalesce(e.typname, t.typname) AS base, t.typcategory = 'A' AS array,
         a.attnotnull AND NOT a.atthasdef AND a.attidentity = '' AND a.attgenerated = '' AS required,
         (SELECT array_agg(enumlabel::text ORDER BY enumsortorder) FROM pg_enum
           WHERE enumtypid = coalesce(e.oid, t.oid)) AS labels
       FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
       LEFT JOIN pg_type e ON e.oid = t.typelem AND t.typcategory = 'A'
       WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
      [name],
    );
    const { rows: foreignKeys } = await client.query<ForeignKey>(
      `SELECT confrelid::regclass::text AS parent,
         ARRAY(SELECT attname::text FROM unnest(conkey) WITH ORDINALITY k(n, i)
           JOIN pg_attribute ON attrelid = conrelid AND attnum = k.n ORDER BY i) AS columns,
         ARRAY(SELECT attname::text FROM unnest(confkey) WITH ORDINALITY k(n, i)
           JOIN pg_attribute ON attrelid = confrelid AND attnum = k.n ORDER BY i) AS "parentColumns"
       FROM pg_constraint WHERE contype = 'f' AND conrelid = $1::regclass`,
      [name],
    );
    shapes.push({
      name,
      tenantColumn: name === 'tenants' ? 'id' : 'tenant_id',
      columns,
      foreignKeys,
      partition,
    });
  }
  return shapes;
}

/** Parents before children, so that every foreign key finds its row. */
function order(all: Shape[]): Shape[] {
  const done = new Set<string>();
  const sorted: Shape[] = [];
  while (sorted.length < all.length) {
    const next = all.find(
      (shape) =>
        !done.has(shape.name) &&
        shape.foreignKeys.every(({ parent }) => parent === shape.name || done.has(parent)),
    );
    if (!next) throw new Error('the foreign keys of the schema form a cycle');
    done.add(next.name);
    sorted.push(next);
  }
  return sorted;
}

/** A deterministic UUID for a name. */
function uuidOf(name: string): string {
  const hex = createHash('sha256').update(name).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** A made-up value of a type, different for each tenant and variant, so unique keys never collide. */
function valueOf(column: Column, n: number, v: number, table: string): string {
  const tag = `${table}-${column.name}-${n}-${v}`;
  if (column.labels) {
    const label = column.labels[0] ?? '';
    return column.array ? `{${label}}` : label;
  }
  if (column.array) return `{${valueOf({ ...column, array: false }, n, v, table)}}`;
  switch (column.base) {
    case 'uuid':
      return uuidOf(tag);
    case 'bool':
      return 'false';
    case 'int2':
    case 'int4':
    case 'int8':
    case 'numeric':
    case 'float4':
    case 'float8':
      return '0';
    case 'timestamptz':
    case 'timestamp':
    case 'date':
      return '2030-01-01T00:00:00Z';
    case 'time':
      return '09:00';
    case 'interval':
      return '1 hour';
    case 'json':
    case 'jsonb':
      return '{}';
    case 'bytea':
      return `\\x${createHash('sha256').update(tag).digest('hex')}`;
    case 'inet':
      return `192.0.2.${n}`;
    case 'citext':
    case 'text':
    case 'varchar':
      return column.name.includes('email') ? `${tag}@example.com` : tag;
    default:
      throw new Error(`${table}.${column.name}: no made-up value for the type ${column.type}`);
  }
}

/** The row of a table in tenant `n`: its keys, its parents in the same tenant, and every required column. */
function rowOf(shape: Shape, n: number, v: number): Row {
  const tenant = TENANTS[n - 1] ?? '';
  const row: Row = { [shape.tenantColumn]: tenant };
  for (const { parent, columns, parentColumns } of shape.foreignKeys) {
    if (parent === shape.name) continue;
    // `tenant_id` is in every composite key and always set: the other columns decide.
    const required = columns.some(
      (name) =>
        name !== shape.tenantColumn &&
        shape.columns.find((column) => column.name === name)?.required,
    );
    if (!required) continue;
    const parentRow = rows.get(parent)?.[n - 1];
    if (!parentRow) throw new Error(`${shape.name}: no row of ${parent} yet`);
    columns.forEach((name, i) => {
      row[name] = parentRow[parentColumns[i] ?? ''] ?? '';
    });
  }
  for (const column of shape.columns) {
    if (row[column.name] === undefined && (column.required || column.name === 'id')) {
      row[column.name] = valueOf(column, n, v, shape.name);
    }
  }
  return { ...row, ...OVERRIDES[shape.name]?.(n, v), [shape.tenantColumn]: tenant };
}

function insertSql(shape: Shape, row: Row) {
  const names = Object.keys(row);
  const casts = names.map((name) => shape.columns.find((column) => column.name === name)?.type);
  const statement = `INSERT INTO ${shape.name} (${names.map((name) => `"${name}"`).join(', ')}) VALUES (${names
    .map((_, i) => `$${i + 1}::${casts[i]}`)
    .join(', ')})`;
  return { statement, values: names.map((name) => row[name]) };
}

async function insert(shape: Shape, row: Row): Promise<void> {
  const { statement, values } = insertSql(shape, row);
  await owner.query(statement, values);
}

/** All rows of a tenant in a table, as the owner sees them, to prove that nothing changed. */
async function snapshot(shape: Shape, tenant: string): Promise<unknown[]> {
  const { rows: found } = await owner.query<{ row: unknown }>(
    `SELECT to_jsonb(t) AS row FROM ${shape.name} t WHERE ${shape.tenantColumn} = $1 ORDER BY to_jsonb(t)::text`,
    [tenant],
  );
  return found;
}

type Outcome = { kind: 'denied' } | { kind: 'rows'; tenants: string[] };

/** Runs a statement as tenant A with a role; a refusal of the database is an outcome, any other error fails. */
async function asA(
  db: Database,
  statement: string,
  values: (string | undefined)[] = [],
): Promise<Outcome> {
  try {
    const result = await db.withTenant({ tenantId: A }, (tx) =>
      tx.execute<{ tenant: string }>(sql.raw(bind(statement, values))),
    );
    return { kind: 'rows', tenants: result.rows.map(({ tenant }) => tenant) };
  } catch (error) {
    if (error instanceof DatabaseError && error.code === DENIED) return { kind: 'denied' };
    throw error;
  }
}

/** Inlines the parameters as literals, because `withTenant` gives a Drizzle transaction. Test values only. */
function bind(statement: string, values: (string | undefined)[]): string {
  return statement.replace(/\$(\d+)/g, (_, i: string) => {
    const value = values[Number(i) - 1];
    return value === undefined ? 'NULL' : `'${value.replaceAll("'", "''")}'`;
  });
}

const tableNames = () => shapes.map(({ name }) => name);

test('the suite discovers every table of the registry, and nothing hides from it', () => {
  expect(tableNames().sort()).toEqual(Object.keys(TABLES).sort());
  for (const shape of shapes) {
    if (shape.partition) continue;
    expect(rows.get(shape.name), shape.name).toHaveLength(SHARED.includes(shape.name) ? 3 : 2);
  }
});

describe.each(Object.keys(TABLES).sort())('[F0.4-AC3] %s', (name) => {
  const shapeOf = () => {
    const shape = shapes.find((candidate) => candidate.name === name);
    if (!shape) throw new Error(`${name} is not in the database`);
    return shape;
  };
  const visible = (tenants: string[]) =>
    TABLES[name as keyof typeof TABLES].rls === 'system_readable'
      ? tenants.filter((tenant) => tenant !== SYSTEM_TENANT_ID)
      : tenants;

  test('no runtime role reads a row of another tenant', async () => {
    const shape = shapeOf();
    const seen: string[] = [];
    for (const { name: role, db } of roles) {
      const outcome = await asA(db, `SELECT ${shape.tenantColumn} AS tenant FROM ${name}`);
      if (outcome.kind === 'denied') continue;
      // The only exceptions: the jobs list the tenants, to work on one after the other, and the search sweep finds
      // the tenants with marks. Both hold ids and times only.
      if (JOBS_READABLE.includes(name) && role === 'dawwen_ops') continue;
      expect(visible(outcome.tenants), role).toEqual([A]);
      seen.push(role);
    }
    // At least one role uses the table, so the test saw more than refusals.
    expect(seen.length).toBeGreaterThan(0);
  });

  test('no runtime role changes or deletes a row of another tenant', async () => {
    const shape = shapeOf();
    const before = await snapshot(shape, B);
    const column = shape.tenantColumn;
    for (const { name: role, db } of roles) {
      for (const statement of [
        `UPDATE ${name} SET ${column} = ${column} WHERE ${column} = $1 RETURNING ${column} AS tenant`,
        `DELETE FROM ${name} WHERE ${column} = $1 RETURNING ${column} AS tenant`,
        // Without the filter too, so that a policy that hides nothing is caught.
        `UPDATE ${name} SET ${column} = ${column} RETURNING ${column} AS tenant`,
      ]) {
        const outcome = await asA(db, statement, [B]);
        if (outcome.kind === 'rows')
          expect(visible(outcome.tenants), `${role}: ${statement}`).not.toContain(B);
      }
    }
    expect(await snapshot(shape, B)).toEqual(before);
  });

  test('no runtime role adds a row to another tenant', async () => {
    const shape = shapeOf();
    if (shape.partition) return;
    const before = await snapshot(shape, B);
    for (const { name: role, db } of roles) {
      const { statement, values } = insertSql(shape, rowOf(shape, 2, 1));
      expect(await asA(db, statement, values), role).toEqual({ kind: 'denied' });
    }
    expect(await snapshot(shape, B)).toEqual(before);
  });

  test('no runtime role moves its own row into another tenant', async () => {
    const shape = shapeOf();
    if (shape.tenantColumn === 'id') return;
    const [ownA, ownB] = [await snapshot(shape, A), await snapshot(shape, B)];
    for (const { name: role, db } of roles) {
      const outcome = await asA(
        db,
        `UPDATE ${name} SET tenant_id = $1 WHERE tenant_id = $2 RETURNING tenant_id AS tenant`,
        [B, A],
      );
      // Only the policy (or a missing right) may refuse: a foreign key failing first would hide a missing WITH CHECK.
      expect(outcome.kind === 'denied' || outcome.tenants.length === 0, role).toBe(true);
    }
    expect([await snapshot(shape, A), await snapshot(shape, B)]).toEqual([ownA, ownB]);
  });

  test.runIf(SHARED.includes(name))(
    'no runtime role changes, deletes or adds a shared row of the system tenant',
    async () => {
      const shape = shapeOf();
      const before = await snapshot(shape, SYSTEM_TENANT_ID);
      expect(before).toHaveLength(1);
      const column = shape.tenantColumn;
      for (const { name: role, db } of roles) {
        for (const statement of [
          `UPDATE ${name} SET ${column} = ${column} WHERE ${column} = $1 RETURNING ${column} AS tenant`,
          `DELETE FROM ${name} WHERE ${column} = $1 RETURNING ${column} AS tenant`,
        ]) {
          const outcome = await asA(db, statement, [SYSTEM_TENANT_ID]);
          if (outcome.kind === 'rows') expect(outcome.tenants, `${role}: ${statement}`).toEqual([]);
        }
        const { statement, values } = insertSql(shape, rowOf(shape, 3, 1));
        expect(await asA(db, statement, values), role).toEqual({ kind: 'denied' });
      }
      expect(await snapshot(shape, SYSTEM_TENANT_ID)).toEqual(before);
    },
  );

  test('sign-in lookups never list a table, and find only the row of their key', async () => {
    const shape = shapeOf();
    const lookup = (key: string) =>
      auth
        .withLookup(key, (tx) =>
          tx.execute<{ tenant: string }>(
            sql.raw(`SELECT ${shape.tenantColumn} AS tenant FROM ${name}`),
          ),
        )
        .then(({ rows: found }) => found.map(({ tenant }) => tenant))
        .catch((error: unknown) => {
          // Refused, or failed on the missing tenant or a key that is not hex: nothing is shown either way.
          if (error instanceof DatabaseError && REFUSALS.includes(error.code ?? '')) return [];
          throw error;
        });
    for (const key of ['', '%', 'unknown@example.com', '00']) {
      expect(visible(await lookup(key)), key).toEqual([]);
    }
    const lookupKey = LOOKUP_KEYS[name];
    if (!lookupKey) return;
    const value = rows.get(name)?.[0]?.[lookupKey.column] ?? '';
    expect(await lookup(lookupKey.hex ? value.replace(/^\\x/, '') : value)).toEqual([A]);
  });
});

test('every sign-in lookup of the registry is tested by its key', () => {
  const lookups = Object.entries(TABLES)
    .filter(([, entry]) => entry.rls === 'auth_lookup')
    .map(([name]) => name);
  expect(Object.keys(LOOKUP_KEYS).sort()).toEqual(lookups.sort());
});

describe('[F0.4-AC3] routing lookups (02-architecture §2.1.1)', () => {
  test('every SECURITY DEFINER function is in this suite', async () => {
    const { rows: functions } = await owner.query<{ name: string }>(
      `SELECT p.oid::regprocedure::text AS name FROM pg_proc p
       WHERE p.prosecdef AND p.pronamespace = 'public'::regnamespace ORDER BY 1`,
    );
    expect(functions.map(({ name }) => name)).toEqual(Object.keys(ROUTING).sort());
  });

  test.each(Object.keys(ROUTING))(
    '%s: a key of tenant A never yields tenant B, and an unknown key yields nothing',
    async (signature) => {
      const routing = ROUTING[signature];
      if (!routing) throw new Error(signature);
      const name = signature.slice(0, signature.indexOf('('));
      const keys = [await routing.prepare(owner, 1), await routing.prepare(owner, 2)];
      const resolve = async (key: Buffer) => {
        const { rows: found } = await auth.withLookup('', (tx) =>
          tx.execute<{ tenant_id: string }>(
            sql`SELECT tenant_id FROM ${sql.identifier(name)}(${key})`,
          ),
        );
        return found.map(({ tenant_id }) => tenant_id);
      };
      for (const [n, tenant] of [A, B].entries()) {
        for (const key of keys[n] ?? []) expect(await resolve(key)).toEqual([tenant]);
      }
      expect(await resolve(createHash('sha256').update('unknown').digest())).toEqual([]);
      expect(await resolve(Buffer.alloc(0))).toEqual([]);
      for (const { name: role, db } of roles) {
        if (role === 'dawwen_auth') continue;
        await expect(
          db.withTenant({ tenantId: A }, (tx) =>
            tx.execute(sql`SELECT * FROM ${sql.identifier(name)}(${keys[1]?.[0] ?? null})`),
          ),
          role,
        ).rejects.toMatchObject({ code: DENIED });
      }
    },
  );
});
