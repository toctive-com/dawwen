// SPDX-License-Identifier: AGPL-3.0-only
// The result of the phone's database check (check.native.ts) in the one line that the scripts of the mobile build read
// (scripts/opens-on-*.sh): on the screen of /dev/database, and in the file a requested check leaves.

export interface DatabaseCheck {
  powersync: string;
  sqlcipher: string;
}

export function checkLine(result: DatabaseCheck | { error: unknown }): string {
  if ('error' in result) {
    const { error } = result;
    return `database-check: failed, ${error instanceof Error ? error.message : String(error)}`;
  }
  return `database-check: ok, powersync ${result.powersync}, sqlcipher ${result.sqlcipher}`;
}
