// SPDX-License-Identifier: AGPL-3.0-only
// The PowerSync schema of the database on a device: views over PowerSync's own tables (02-architecture §3.4.2).
import { column, Schema, Table } from '@powersync/common';
import { type ColumnType, LOCAL_TABLES, SYNCED_TABLES, UPLOAD_TABLES } from './tables.js';

const columnsOf = (columns: Readonly<Record<string, ColumnType>>) =>
  Object.fromEntries(Object.entries(columns).map(([name, type]) => [name, column[type]]));

const tablesOf = (
  tables: Readonly<Record<string, Readonly<Record<string, ColumnType>>>>,
  options: { localOnly?: boolean; insertOnly?: boolean } = {},
) =>
  Object.fromEntries(
    Object.entries(tables).map(([name, columns]) => [name, new Table(columnsOf(columns), options)]),
  );

export const APP_SCHEMA = new Schema({
  ...tablesOf(SYNCED_TABLES),
  // A row exists only in the upload queue, which the connector reads (§3.4).
  ...tablesOf(UPLOAD_TABLES, { insertOnly: true }),
  ...tablesOf(LOCAL_TABLES, { localOnly: true }),
});
