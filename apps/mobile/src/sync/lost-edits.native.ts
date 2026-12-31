// SPDX-License-Identifier: AGPL-3.0-only
// The note that a database whose key was lost went into quarantine (database.native.ts), with what it still had to
// upload. A small file of the documents directory that the sync status reads once and turns into a notice.
import { File, Paths } from 'expo-file-system';

const noteOf = (userId: string) => new File(Paths.document, `dawwen-${userId}.lost-edits`);

/** What the notes said, once read: the file is deleted, the notice stays while the app runs. */
const read = new Map<string, Date | undefined>();

/** Remembers that the edits of `userId` on this device made before `at` and not yet uploaded are lost. */
export function markLostEdits(userId: string, at: Date): void {
  noteOf(userId).writeSync(at.toISOString());
  read.delete(userId);
}

/** The time of the loss, if any. The note is read once and deleted, so a later start of the app says nothing. */
export function lostEditsOf(userId: string): Date | undefined {
  if (read.has(userId)) return read.get(userId);
  const note = noteOf(userId);
  let at: Date | undefined;
  if (note.exists) {
    at = new Date(note.textSync());
    note.delete();
    if (Number.isNaN(at.getTime())) at = undefined;
  }
  read.set(userId, at);
  return at;
}

/** Deletes the note of `userId` (the remote wipe). */
export function forgetLostEdits(userId: string): void {
  const note = noteOf(userId);
  if (note.exists) note.delete();
  read.delete(userId);
}
