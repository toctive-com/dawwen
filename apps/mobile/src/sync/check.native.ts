// SPDX-License-Identifier: AGPL-3.0-only
// A check of the phone's database without an account or a server (/dev/database, scripts/opens-on-*.sh): op-sqlite
// loads, PowerSync's SQLite extension runs, `APP_SCHEMA` is created, and the file is encrypted.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { open } from '@op-engineering/op-sqlite';
import { PowerSyncDatabase } from '@powersync/react-native';
import { databaseDirectory, newKey, removeDatabase } from './database.native';

/** Left in the documents directory after a check that passed, so that a script can look at it. */
export const CHECK_FILE = 'dawwen-check.db';

export interface DatabaseCheck {
  powersync: string;
  sqlcipher: string;
}

export async function checkDatabase(): Promise<DatabaseCheck> {
  removeDatabase(CHECK_FILE);
  try {
    const db = new PowerSyncDatabase({
      schema: APP_SCHEMA,
      database: {
        dbFilename: CHECK_FILE,
        dbLocation: databaseDirectory(),
        // A key for this check only: the file holds nothing.
        sqliteOptions: { encryptionKey: newKey() },
      },
    });
    let found: DatabaseCheck;
    try {
      await db.init();
      const { powersync } = await db.get<{ powersync: string }>(
        'SELECT powersync_rs_version() AS powersync',
      );
      const cipher = await db.getOptional<{ cipher_version: string }>('PRAGMA cipher_version');
      if (!cipher?.cipher_version) throw new Error('SQLite was built without SQLCipher');
      found = { powersync, sqlcipher: cipher.cipher_version };
    } finally {
      await db.close();
    }
    if (isReadableWithoutKey()) throw new Error('the database can be read without its key');
    return found;
  } catch (error) {
    removeDatabase(CHECK_FILE);
    throw error;
  }
}

/** SQLCipher only reads the file at the first statement, which fails without the key ("file is not a database"). */
function isReadableWithoutKey(): boolean {
  const plain = open({ name: CHECK_FILE, location: databaseDirectory() });
  try {
    plain.executeSync('SELECT count(*) FROM sqlite_master');
    return true;
  } catch {
    return false;
  } finally {
    plain.close();
  }
}
