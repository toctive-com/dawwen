// SPDX-License-Identifier: AGPL-3.0-only
// A check of the phone's database without an account or a server (/dev/database, scripts/opens-on-*.sh): op-sqlite
// loads, PowerSync's SQLite extension runs, `APP_SCHEMA` is created, and the file is encrypted.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { open } from '@op-engineering/op-sqlite';
import { PowerSyncDatabase } from '@powersync/react-native';
import { File, Paths } from 'expo-file-system';
import { isTestBuild } from '../variant';
import { checkLine, type DatabaseCheck } from './check-line';
import { databaseDirectory, newKey, removeDatabase } from './database.native';

/** Left in the documents directory after a check that passed, so that a script can look at it. */
export const CHECK_FILE = 'dawwen-check.db';

/**
 * Asks for the check at the next start (scripts/opens-on-ios.sh). The iOS simulator asks before it opens a link of the
 * app, and a script cannot answer, so there the request is this file in the app's documents rather than a link.
 */
export const CHECK_REQUEST = 'dawwen-check-request';

export type { DatabaseCheck } from './check-line';
export { checkLine } from './check-line';

/** Written last by a check asked for with `CHECK_REQUEST`: its result, in the line of `checkLine`. */
export const CHECK_DONE = 'dawwen-check.done';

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

/**
 * Runs the check once when a development or a preview build finds `CHECK_REQUEST` at its start, and writes its result to
 * `CHECK_DONE` as the last step: a script waits for that file rather than for a guessed time.
 */
export function runRequestedCheck(): void {
  if (!isTestBuild()) return;
  const request = new File(Paths.document, CHECK_REQUEST);
  if (!request.exists) return;
  const done = new File(Paths.document, CHECK_DONE);
  if (done.exists) done.delete();
  request.delete();
  void checkDatabase()
    .then(
      (found) => checkLine(found),
      (error: unknown) => checkLine({ error }),
    )
    .then((line) => done.writeSync(`${line}\n`))
    .catch(() => undefined);
}
