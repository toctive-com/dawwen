// SPDX-License-Identifier: AGPL-3.0-only
// Generates what PowerSync sends to devices, and the tables on the devices, from packages/db/src/registry.ts
// (02-architecture §2.13, §3.4.2). With --check it fails on drift instead.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type SyncedTable, syncedTables } from '@dawwen/db';
import { update } from './api-client.js';

const GENERATED = 'Generated from packages/db/src/registry.ts by `pnpm sync:config`. Do not edit.';

const OF_USER = `"user_id" = auth.user_id() AND "tenant_id" = auth.parameter('tenant_id')`;
const OF_TENANT = `"tenant_id" = auth.parameter('tenant_id')`;

function renderQuery({ name, bucket, windowed, rows, atLeast, columns }: SyncedTable): string {
  const selected = ['id', ...Object.keys(columns)].map((column) => `"${column}"`).join(', ');
  const filters = [
    bucket === 'user' ? OF_USER : OF_TENANT,
    ...(windowed ? ['"in_window" = true'] : []),
    // Not IN: PowerSync reads its right side as JSON.
    ...Object.entries(rows).map(
      ([column, values]) => `(${values.map((value) => `"${column}" = '${value}'`).join(' OR ')})`,
    ),
    ...Object.entries(atLeast).map(([column, least]) => `"${column}" >= ${least}`),
  ];
  return [
    '      - >-',
    `        SELECT ${selected}`,
    `        FROM "${name}"`,
    `        WHERE ${filters.join(' AND ')}`,
  ].join('\n');
}

/** The streams of PowerSync. Queries with the same filter share a bucket, so there is one stream for each. */
export function renderStreams(tables: SyncedTable[]): string {
  const buckets = [...new Set(tables.map(({ bucket }) => bucket))].sort();
  return `# SPDX-License-Identifier: AGPL-3.0-only
# ${GENERATED}
# After a change of the queries, every device downloads its data again.
config:
  edition: 3
  timestamp_max_precision: milliseconds
streams:
${buckets
  .map(
    (bucket) => `  ${bucket}:
    auto_subscribe: true
    queries:
${tables
  .filter((table) => table.bucket === bucket)
  .map(renderQuery)
  .join('\n')}`,
  )
  .join('\n')}
`;
}

const renderRecord = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([column, type]) => `    ${column}: '${type}',\n`)
    .join('');

/** The tables on devices, without `id`, which PowerSync adds, and how a device reads their values. */
export function renderTables(tables: SyncedTable[]): string {
  const entries = tables.map(({ name, columns }) => `  ${name}: {\n${renderRecord(columns)}  },\n`);
  const decoding = tables
    .filter((table) => Object.keys(table.decoding).length > 0)
    .map(({ name, decoding: columns }) => `  ${name}: {\n${renderRecord(columns)}  },\n`);
  return `// SPDX-License-Identifier: AGPL-3.0-only
// ${GENERATED}
export const SYNCED_TABLES = {
${entries.join('')}} as const;

/** Booleans are stored as 0 or 1, JSON and lists as text (02-architecture §3.4.2). */
export const SYNCED_DECODING = {
${decoding.join('')}} as const;
`;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, '../..');
  const check = process.argv.includes('--check');
  const tables = syncedTables();
  const changed = update(
    {
      [resolve(root, 'infra/powersync/sync.yaml')]: renderStreams(tables),
      [resolve(root, 'packages/sync/src/client/synced-tables.gen.ts')]: renderTables(tables),
    },
    check,
  );
  if (check && changed.length > 0) {
    console.error('The sync configuration does not match the registry. Run `pnpm sync:config`.');
    process.exitCode = 1;
  } else if (!check) console.log(`Sync configuration: ${changed.length} files changed.`);
}
