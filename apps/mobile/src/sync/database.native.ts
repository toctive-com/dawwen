// SPDX-License-Identifier: AGPL-3.0-only
// PowerSync's database on a phone (T0.5-07): op-sqlite built with SQLCipher (F0.5 "On-device protection"), one encrypted
// file per user in the app's documents directory, and its key in the Keychain (iOS) or the Keystore (Android). The web
// app and the desktop app use database.ts.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { type CommonPowerSyncDatabase, PowerSyncDatabase } from '@powersync/react-native';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { fileOf } from './file';

/** Readable after the first unlock, so that sync in the background works; never in a backup or on another device. */
const KEYCHAIN: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/**
 * A raw 256-bit key in SQLCipher's `x'…'` notation. SQLCipher takes it as it is: a passphrase would cost a key derivation
 * (PBKDF2, 256 000 rounds) at each of the six connections that PowerSync opens.
 */
const KEY = /^x'[0-9a-f]{64}'$/;

/** The files that SQLite keeps next to a database. */
const COMPANIONS = ['', '-wal', '-shm', '-journal'];

export const keyNameOf = (userId: string) => `dawwen.database-key.${userId}`;

export function newKey(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return `x'${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}'`;
}

/** Where the databases lie: the app's documents directory, which only the app can read and the system never clears. */
export function databaseDirectory(): string {
  return decodeURI(Paths.document.uri.replace(/^file:\/\//, '')).replace(/\/$/, '');
}

/** Deletes `file` and SQLite's files next to it. A journal left behind would be applied to the next file of that name. */
export function removeDatabase(file: string): void {
  for (const suffix of COMPANIONS) {
    const companion = new File(Paths.document, `${file}${suffix}`);
    if (companion.exists) companion.delete();
  }
}

/** One lookup per user while the app runs: two starts at once must never make two keys. */
const keys = new Map<string, Promise<string>>();

/**
 * The key of `userId`'s database. A user without one gets a new key and a new file. A file whose key is gone cannot be
 * read by anyone, so it is deleted first: the Keychain keeps nothing of `THIS_DEVICE_ONLY` when a backup is restored to
 * another iPhone, while the documents directory comes back. Its rows come again from the server; what it still had to
 * upload is lost with the key. Any failure to read the store stops the start: the app never opens a file without a key.
 */
export function keyOf(userId: string): Promise<string> {
  let key = keys.get(userId);
  if (!key) {
    key = findOrMakeKey(userId);
    keys.set(userId, key);
    key.catch(() => keys.delete(userId));
  }
  return key;
}

async function findOrMakeKey(userId: string): Promise<string> {
  const name = keyNameOf(userId);
  const stored = await SecureStore.getItemAsync(name, KEYCHAIN);
  if (stored !== null && KEY.test(stored)) return stored;
  removeDatabase(fileOf(userId));
  const key = newKey();
  await SecureStore.setItemAsync(name, key, KEYCHAIN);
  return key;
}

/**
 * The database of `userId`. Signing out keeps it and its key (F0.4: a session that ends never deletes local data). The
 * stream goes over a WebSocket like on the web (start.ts): React Native's own, so no streaming `fetch` is needed.
 */
export async function openDatabase(userId: string): Promise<CommonPowerSyncDatabase> {
  const encryptionKey = await keyOf(userId);
  return new PowerSyncDatabase({
    schema: APP_SCHEMA,
    database: {
      dbFilename: fileOf(userId),
      dbLocation: databaseDirectory(),
      sqliteOptions: { encryptionKey },
    },
  });
}
