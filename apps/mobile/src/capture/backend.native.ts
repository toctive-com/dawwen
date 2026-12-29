// SPDX-License-Identifier: AGPL-3.0-only
// The capture directory of a phone: `documentDirectory/captures/` (02-architecture §3.5 step 2), not the cache, which
// the system may empty. Browsers and the desktop app use backend.ts.
//
// - iOS: the directory is excluded from iCloud and device backups (the audio is uploaded anyway, a backup would
//   only hold a second copy) and has the protection class `completeUntilFirstUserAuthentication`, so a capture made
//   on the lock screen can be written and the background uploader can read while the phone is locked (§9.1).
//   Both are set by the module of modules/capture-storage at every start, so files made by an older build follow.
// - Android: the app's private storage; `allowBackup: false` (app.config.ts) keeps it out of Google backups.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { protectCaptureDirectory } from './protection';
import type { FileBackend } from './store';

export const CAPTURE_DIRECTORY = 'captures';

// eslint-disable-next-line @typescript-eslint/require-await -- one signature with backend.ts; a throw rejects
export async function openCaptureBackend(): Promise<FileBackend> {
  const directory = new Directory(Paths.document, CAPTURE_DIRECTORY);
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  protectCaptureDirectory(directory.uri);
  const file = (name: string) => new File(directory, name);
  return {
    list: () =>
      Promise.resolve(
        directory.list().flatMap((entry) => (entry instanceof File ? [entry.name] : [])),
      ),
    size: (name) => {
      const found = file(name);
      return Promise.resolve(found.exists ? found.size : null);
    },
    append: async (name, bytes) => {
      const target = file(name);
      if (!target.exists) target.create();
      if (bytes.length > 0) await target.write(bytes, { append: true });
    },
    read: async (name, offset, length) => {
      const handle = file(name).open(FileMode.ReadOnly);
      try {
        handle.offset = offset;
        return await handle.readBytes(length);
      } finally {
        handle.close();
      }
    },
    writeText: async (name, text) => {
      const target = file(name);
      if (!target.exists) target.create();
      await target.write(text);
    },
    readText: (name) => {
      const found = file(name);
      return Promise.resolve(found.exists ? found.textSync() : null);
    },
    move: (from, to) => {
      file(from).moveSync(file(to), { overwrite: true });
      return Promise.resolve();
    },
    remove: (name) => {
      const found = file(name);
      if (found.exists) found.delete();
      return Promise.resolve();
    },
  };
}
