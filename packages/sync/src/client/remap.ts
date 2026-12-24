// SPDX-License-Identifier: AGPL-3.0-only
// The device's side of an `id_remap` (02-architecture §3.4 rule 11): the server kept its own row instead of the one that a
// command of this device created. The server already rewrites the later commands of this device; here the device rewrites
// what it keeps itself, so screens show the server's row at once, before the next checkpoint replaces the local rows.
import { DEVICE_ROWS } from '@dawwen/core';
import { columnsOf, quote } from './codec.js';
import type { SqlExecutor } from './repo.js';
import { SYNCED_DECODING } from './tables.js';

/** Columns that can hold an id: text, not JSON or booleans. */
function idColumnsOf(table: string): string[] {
  const decoded = (SYNCED_DECODING as Readonly<Record<string, Readonly<Record<string, string>>>>)[
    table
  ];
  return columnsOf(table).filter((column) => column !== 'id' && !decoded?.[column]);
}

/** In the transaction that records the outcome of the upload. */
export async function applyRemap(
  tx: SqlExecutor,
  remap: Readonly<Record<string, string>>,
  at: Date,
): Promise<void> {
  for (const [local, server] of Object.entries(remap)) {
    await tx.execute('DELETE FROM local_id_remap WHERE id = ?', [local]);
    await tx.execute('INSERT INTO local_id_remap (id, server_id, at) VALUES (?, ?, ?)', [
      local,
      server,
      at.toISOString(),
    ]);
    for (const table of Object.keys(DEVICE_ROWS)) {
      const name = quote(table);
      const [own] = await tx.getAll<Record<string, unknown>>(`SELECT * FROM ${name} WHERE id = ?`, [
        local,
      ]);
      if (own) {
        const [kept] = await tx.getAll(`SELECT id FROM ${name} WHERE id = ?`, [server]);
        // Until the server's row arrives, the device's row stands in for it under the server's id.
        if (!kept) {
          const columns = columnsOf(table).filter((column) => Object.hasOwn(own, column));
          await tx.execute(
            `INSERT INTO ${name} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
            columns.map((column) =>
              column === 'id' ? server : (own[column] as string | number | null),
            ),
          );
        }
        await tx.execute(`DELETE FROM ${name} WHERE id = ?`, [local]);
      }
      for (const column of idColumnsOf(table)) {
        await tx.execute(`UPDATE ${name} SET ${quote(column)} = ? WHERE ${quote(column)} = ?`, [
          server,
          local,
        ]);
      }
    }
    await tx.execute('UPDATE local_action_log SET entity_id = ? WHERE entity_id = ?', [
      server,
      local,
    ]);
    // A kept command names the id in its arguments; ids are UUIDs, so the text is unique.
    await tx.execute(
      `UPDATE local_rejected_commands SET args = replace(args, ?, ?) WHERE instr(args, ?) > 0`,
      [local, server, local],
    );
  }
}

/** The id that the server kept for an id of this device, for a screen that still holds the old one. */
export async function resolveId(tx: Pick<SqlExecutor, 'getAll'>, id: string): Promise<string> {
  const [row] = await tx.getAll<{ server_id: string }>(
    'SELECT server_id FROM local_id_remap WHERE id = ?',
    [id],
  );
  return row?.server_id ?? id;
}
