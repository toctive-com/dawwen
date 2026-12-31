// SPDX-License-Identifier: AGPL-3.0-only
// PowerSync's database on a phone (T0.5-07): op-sqlite built with SQLCipher (F0.5 "On-device protection"), one encrypted
// file per user in the app's documents directory, and its key in the Keychain (iOS) or the Keystore (Android). The web
// app and the desktop app use database.ts.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { type CommonPowerSyncDatabase, PowerSyncDatabase } from '@powersync/react-native';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { fileOf } from './file';
import { forgetLostEdits, markLostEdits } from './lost-edits';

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

/** How long a database whose key was lost stays in quarantine before it is deleted. */
export const QUARANTINE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** `dawwen-<user>.db.orphaned-<ms since 1970>`, and SQLite's files next to it. */
const QUARANTINED = /^dawwen-.+\.orphaned-(\d+)(?:-wal|-shm|-journal)?$/;

/**
 * Moves `file` and SQLite's files next to it aside, as `<file>.orphaned-<time>`, so that a new database can take its name.
 * Nothing can read it without its key; it is kept for `QUARANTINE_DAYS` rather than destroyed at once, so that the loss
 * can still be looked into on the device. Returns whether there was a database. SQLite's files without their database
 * hold nothing and are deleted.
 */
export function quarantineDatabase(file: string, at: Date): boolean {
  if (!new File(Paths.document, file).exists) {
    removeDatabase(file);
    return false;
  }
  for (const suffix of COMPANIONS) {
    const companion = new File(Paths.document, `${file}${suffix}`);
    if (companion.exists) companion.rename(`${file}.orphaned-${at.getTime()}${suffix}`);
  }
  return true;
}

/** Deletes the databases in quarantine for longer than `QUARANTINE_DAYS`, of every user of the device. */
export function pruneQuarantine(now: Date): void {
  const oldest = now.getTime() - QUARANTINE_DAYS * DAY_MS;
  for (const entry of Paths.document.list()) {
    if (!(entry instanceof File)) continue;
    const time = QUARANTINED.exec(entry.name)?.[1];
    if (time !== undefined && Number(time) < oldest) entry.delete();
  }
}

/** One lookup per user while the app runs: two starts at once must never make two keys. */
const keys = new Map<string, Promise<string>>();

/**
 * The key of `userId`'s database. A user without one gets a new key and a new file. A file whose key is gone cannot be
 * read by anyone: the Keychain keeps nothing of `THIS_DEVICE_ONLY` when a backup is restored to another iPhone while the
 * documents directory comes back, and Android's Keystore can lose its entry. Its rows come again from the server, but
 * what it still had to upload is lost with the key, so the file goes into quarantine and the user is told
 * (`markLostEdits`, shown by the sync status). Any failure to read the store stops the start (the provider tries again
 * later): the app never opens a file without a key.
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
  const now = new Date();
  if (quarantineDatabase(fileOf(userId), now)) markLostEdits(userId, now);
  const key = newKey();
  await SecureStore.setItemAsync(name, key, KEYCHAIN);
  return key;
}

/**
 * The database of `userId`. Signing out keeps it and its key (F0.4: a session that ends never deletes local data). The
 * stream goes over a WebSocket like on the web (start.ts): React Native's own, so no streaming `fetch` is needed.
 */
export async function openDatabase(userId: string): Promise<CommonPowerSyncDatabase> {
  try {
    pruneQuarantine(new Date());
  } catch {
    // Old files are no reason not to sync; the next start tries again.
  }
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

/**
 * Deletes `userId`'s database, the ones in quarantine and its key, for the remote wipe only (auth/erase-local.ts). The
 * database must be closed first (`SyncSlot`). Without the key, a copy that escaped deletion can be read by nobody.
 */
export async function deleteDatabase(userId: string): Promise<void> {
  const file = fileOf(userId);
  keys.delete(userId);
  try {
    removeDatabase(file);
    for (const entry of Paths.document.list()) {
      if (entry instanceof File && entry.name.startsWith(`${file}.orphaned-`)) entry.delete();
    }
    forgetLostEdits(userId);
  } finally {
    await SecureStore.deleteItemAsync(keyNameOf(userId), KEYCHAIN);
  }
}
