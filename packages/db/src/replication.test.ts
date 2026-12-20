// SPDX-License-Identifier: AGPL-3.0-only
import {
  bigint,
  boolean,
  customType,
  date,
  getTableConfig,
  interval,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import { type TableEntry, TABLES } from './registry.js';
import { sqliteType, syncedTables } from './replication.js';

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const example = pgTable('example', {
  uuid: uuid(),
  text: text(),
  list: text().array(),
  kind: pgEnum('kind', ['a', 'b'])(),
  date: date(),
  json: jsonb(),
  instant: timestamp({ withTimezone: true, precision: 3 }),
  small: smallint(),
  big: bigint({ mode: 'number' }),
  yes: boolean(),
  real: real(),
  money: numeric({ precision: 12, scale: 2 }),
  bytes: bytea(),
  local: timestamp(),
  span: interval(),
});
const typeOf = (name: string) => {
  const column = getTableConfig(example).columns.find((one) => one.name === name);
  if (!column) throw new Error(name);
  return sqliteType(column);
};

test.each([
  ['uuid', 'text'],
  ['text', 'text'],
  ['list', 'text'],
  ['kind', 'text'],
  ['date', 'text'],
  ['json', 'text'],
  ['instant', 'text'],
  ['small', 'integer'],
  ['big', 'integer'],
  ['yes', 'integer'],
  ['real', 'real'],
  ['money', 'real'],
  ['bytes', undefined],
])('%s is %s on a device', (name, type) => {
  expect(typeOf(name)).toBe(type);
});

test('a type without a known form on devices is an error', () => {
  expect(() => typeOf('local')).toThrow('local: no type on devices for timestamp');
  expect(() => typeOf('span')).toThrow('span: no type on devices for interval');
});

test('devices receive the tables that the registry says, and no other', () => {
  const expected = Object.entries<TableEntry>(TABLES)
    .filter(([, { sync }]) => sync)
    .map(([name]) => name);
  expect(syncedTables().map(({ name }) => name)).toEqual(expected.sort());
});

test('every table has the columns that its stream filters by', () => {
  for (const { name, bucket, windowed, columns } of syncedTables()) {
    expect(columns, name).toHaveProperty('tenant_id');
    if (bucket === 'user') expect(columns, name).toHaveProperty('user_id');
    expect('in_window' in columns, name).toBe(windowed);
    expect(columns, name).not.toHaveProperty('id');
  }
});
