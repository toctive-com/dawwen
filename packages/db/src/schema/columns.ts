// SPDX-License-Identifier: AGPL-3.0-only
// Columns that follow the conventions of 02-architecture §2.1. Property names are the column names.
import { boolean, customType, pgEnum, timestamp, uuid } from 'drizzle-orm/pg-core';

/** A Postgres enum with the values of a zod enum from `core`. */
export const enumFrom = <Value extends string>(name: string, schema: { options: Value[] }) =>
  pgEnum(name, schema.options as [Value, ...Value[]]);

/** Text that compares without regard to case. */
export const citext = customType<{ data: string }>({ dataType: () => 'citext' });

export const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });

/** Written by the Repo with the folds of core, never by SQL (§2.1 "Text search"). */
export const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** A fractional index. Sorted by bytes, like on the devices; a language's order would differ. */
export const sortKey = customType<{ data: string }>({ dataType: () => 'text COLLATE "C"' });

export const instant = () => timestamp({ withTimezone: true });

/** UUIDv7, created by the client. */
export const id = () => uuid().primaryKey();

/** For tables of which devices get only the recent rows. Kept by the server, because PowerSync has no clock (§2.13). */
export const inWindow = () => boolean().notNull().default(true);

/** `updated_at` is set by a trigger, so it is right whoever writes the row. */
export const timestamps = () => ({
  created_at: instant().notNull().defaultNow(),
  updated_at: instant().notNull().defaultNow(),
});
