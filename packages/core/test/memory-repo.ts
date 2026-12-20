// SPDX-License-Identifier: AGPL-3.0-only
// A Repo for the tests of `core`, until the one of the devices exists (T0.5-07). It passes the contract.
import { z } from 'zod';
import type { ContractBench } from '../src/commands/contract.js';
import {
  addressGenderSchema,
  CommandError,
  type Json,
  localeSchema,
  numeralsSchema,
  type Repo,
  type Row,
  SETTINGS_GROUPS,
  themeSchema,
  type Where,
  workspaceColorSchema,
  workspaceIconSchema,
  workspaceKindSchema,
} from '../src/index.js';

const instant = z.iso.datetime({ precision: 3 });
const stamps = { id: z.uuid(), tenant_id: z.uuid(), created_at: instant, updated_at: instant };
const settingsGroups = Object.fromEntries(
  Object.keys(SETTINGS_GROUPS).map((group) => [group, z.json().default({ v: 1 })]),
);
const TABLES = {
  workspaces: z.strictObject({
    ...stamps,
    name: z.string(),
    name_alt: z.string().nullable().default(null),
    kind: workspaceKindSchema,
    color: workspaceColorSchema.nullable().default(null),
    icon: workspaceIconSchema.nullable().default(null),
    timezone: z.string().nullable().default(null),
    capacity_share_pct: z.int().min(0).max(100).nullable().default(null),
    vocabulary: z.array(z.string()).default([]),
    pulse_enabled: z.boolean().default(true),
    work_days: z.array(z.int().min(0).max(6)).min(1).nullable().default(null),
    work_hours: z.array(z.json()).nullable().default(null),
    weekend_active: z.boolean().default(false),
    sort_key: z.string(),
    archived_at: instant.nullable().default(null),
    created_by: z.strictObject({ kind: z.literal('user'), user_id: z.uuid() }),
    deleted_at: instant.nullable().default(null),
  }),
  user_settings: z.strictObject({
    ...stamps,
    user_id: z.uuid(),
    locale: localeSchema,
    timezone: z.string(),
    numerals: numeralsSchema.default('latn'),
    theme: themeSchema.default('system'),
    address_gender: addressGenderSchema.nullable().default(null),
    location_lat: z.number().nullable().default(null),
    location_lng: z.number().nullable().default(null),
    location_city: z.string().nullable().default(null),
    religious_features_enabled: z.boolean().nullable().default(null),
    ...settingsGroups,
  }),
};
type Tables = Record<string, Row[]>;

function schemaOf(table: string) {
  if (!Object.hasOwn(TABLES, table)) throw new TypeError(`No table ${table}`);
  return TABLES[table as keyof typeof TABLES];
}

const isActive = (row: Row) => row['deleted_at'] === null;
const nameOf = (row: Row) => (row['name'] as string).toLowerCase();

function createRepo(tables: Tables, tenantId: string, userId: string, now: () => string): Repo {
  const rowsOf = (table: string) => {
    schemaOf(table);
    return (tables[table] ??= []);
  };
  const find = (table: string, where: Where) => {
    const columns = schemaOf(table).shape;
    const unknown = Object.keys(where).find((column) => !Object.hasOwn(columns, column));
    if (unknown) throw new TypeError(`No column ${unknown}`);
    return rowsOf(table).filter((row) =>
      Object.entries(where).every(([column, value]) => row[column] === value),
    );
  };
  // `async`, so that a mistake rejects and does not throw at once.
  /* eslint-disable @typescript-eslint/require-await */
  return {
    get: async (table, id) => cloneOf(find(table, { id })[0]),
    find: async (table, where) => cloneOf(find(table, where)),
    insert: async (table, row) => {
      const full = schemaOf(table).parse({
        ...row,
        tenant_id: tenantId,
        created_at: now(),
        updated_at: now(),
        ...(table === 'workspaces' && { created_by: { kind: 'user', user_id: userId } }),
      }) as Row;
      if (find(table, { id: row.id }).length > 0) throw new CommandError('E_ALREADY_EXISTS');
      if (
        table === 'workspaces' &&
        rowsOf(table).some((other) => isActive(other) && nameOf(other) === nameOf(full))
      ) {
        throw new CommandError('E_CONFLICT_NATURAL_KEY');
      }
      rowsOf(table).push(cloneOf(full));
    },
    update: async (table, id, patch) => {
      const [row] = find(table, { id });
      if (row) Object.assign(row, schemaOf(table).parse({ ...row, ...patch, updated_at: now() }));
    },
  };
  /* eslint-enable @typescript-eslint/require-await */
}

const cloneOf = <T extends Json | Tables | undefined>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

/** One tenant with one user. `wrap` can break the Repo, to see that the contract notices. */
export function createMemoryBench(wrap: (repo: Repo) => Repo = (repo) => repo): ContractBench {
  let count = 0;
  const newId = () => `00000000-0000-7000-8000-${String(++count).padStart(12, '0')}`;
  const session = { tenantId: newId(), userId: newId() };
  let tables: Tables = {};
  const settings = schemaOf('user_settings').parse({
    id: newId(),
    tenant_id: session.tenantId,
    user_id: session.userId,
    locale: 'ar',
    timezone: 'Africa/Cairo',
    created_at: '2026-12-19T10:00:00.000Z',
    updated_at: '2026-12-19T10:00:00.000Z',
  }) as Row;
  tables['user_settings'] = [settings];
  let seconds = 0;
  const now = () => new Date(Date.UTC(2026, 11, 19, 10, 0, seconds)).toISOString();
  return {
    session,
    newId,
    tick: () => Promise.resolve(void seconds++),
    transact: async (work) => {
      const copy = cloneOf(tables);
      const result = await work(wrap(createRepo(copy, session.tenantId, session.userId, now)));
      tables = copy;
      return result;
    },
  };
}
