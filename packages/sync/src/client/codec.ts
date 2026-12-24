// SPDX-License-Identifier: AGPL-3.0-only
// Values between commands and SQLite (02-architecture §3.4.2): booleans are 0 or 1, JSON and lists are text, moments are
// text in UTC with milliseconds.
import type { Json, Row } from '@dawwen/core';
import { SYNCED_DECODING, SYNCED_TABLES } from './tables.js';

type Decoding = 'boolean' | 'json';

export type SqlValue = string | number | null;

const decodingOf = (table: string, column: string): Decoding | undefined =>
  (SYNCED_DECODING as Readonly<Record<string, Readonly<Record<string, Decoding>>>>)[table]?.[
    column
  ];

/** The columns of a synced table, `id` included. Throws for a table that devices do not have. */
export function columnsOf(table: string): string[] {
  if (!Object.hasOwn(SYNCED_TABLES, table)) throw new TypeError(`No table ${table} on devices`);
  return ['id', ...Object.keys(SYNCED_TABLES[table as keyof typeof SYNCED_TABLES])];
}

/** A value of a command as SQLite stores it. */
export function encodeValue(table: string, column: string, value: Json): SqlValue {
  if (value === null) return null;
  if (decodingOf(table, column) === 'json') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object') throw new TypeError(`${table}.${column} holds no list or object`);
  return value;
}

/** A value that SQLite gives back, as commands see it. */
export function decodeValue(table: string, column: string, value: unknown): Json {
  if (value === null || value === undefined) return null;
  const decoding = decodingOf(table, column);
  if (decoding === 'boolean') return value === 1 || value === '1' || value === true;
  if (decoding === 'json' && typeof value === 'string') return JSON.parse(value) as Json;
  return value as Json;
}

/** A row of SQLite as commands see it. Columns that devices do not know are left out. */
export function decodeRow(table: string, row: Record<string, unknown>): Row {
  return Object.fromEntries(
    columnsOf(table)
      .filter((column) => Object.hasOwn(row, column))
      .map((column) => [column, decodeValue(table, column, row[column])]),
  );
}

/** `"name"`: every name comes from the generated tables, never from outside, and is quoted anyway. */
export const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;
